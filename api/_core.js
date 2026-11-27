// Shared API for the hosted versions (Vercel functions and the Cloudflare Worker).
// handleApi(request, { env, storage, platform }) → Response | null
//   env:      { TMDB_API_KEY }
//   storage:  { get(key) → string|null, put(key, string) } for saved stores, or null
//   platform: 'vercel' | 'cloudflare'
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const IMG_HOSTS = /(^|\.)tmdb\.org$/i; // TMDB posters only
const TMDB_HOSTS = ['https://api.themoviedb.org', 'https://api.tmdb.org'];
const cors = { 'Access-Control-Allow-Origin': '*' };
const cache = (s) => ({ 'Cache-Control': `public, max-age=${s}, s-maxage=${s}` });

export async function handleApi(request, { env = {}, storage = null, platform = 'vercel' } = {}) {
  const url = new URL(request.url);
  const cf = (ttl) => (platform === 'cloudflare' ? { cf: { cacheTtl: ttl, cacheEverything: true } } : {});
  const key = String(env.TMDB_API_KEY || '').trim();

  switch (url.pathname) {
    case '/api/config':
      return Response.json({ tmdb: !!key, tmdbStatus: key ? 'ok' : 'none', store: !!storage, hosted: true, platform }, { headers: { ...cors, 'Cache-Control': 'no-store' } });

    case '/api/tmdb-key':
      return Response.json({ status: 'none', error: 'On a hosted site, set TMDB_API_KEY in the host\'s environment settings.' }, { status: 403, headers: cors });

    case '/api/rss': {
      const u = url.searchParams.get('u') || '';
      if (!/^[A-Za-z0-9_]{1,40}$/.test(u)) return new Response('bad username', { status: 400, headers: cors });
      const r = await fetch(`https://letterboxd.com/${u}/rss/`, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml,text/xml;q=0.9,*/*;q=0.8' }, ...cf(300) });
      const status = r.ok ? 200 : r.status === 404 ? 404 : 502;
      return new Response(await r.text(), { status, headers: { ...cors, 'Content-Type': 'application/rss+xml; charset=utf-8', ...(r.ok ? cache(300) : {}) } });
    }

    case '/api/img': {
      let target;
      try { target = new URL(url.searchParams.get('url')); } catch { return new Response('bad url', { status: 400, headers: cors }); }
      if (target.protocol !== 'https:' || !IMG_HOSTS.test(target.hostname)) return new Response('host not allowed', { status: 403, headers: cors });
      const r = await fetch(target, { headers: { 'User-Agent': UA, Referer: 'https://letterboxd.com/' }, ...cf(604800) });
      return new Response(r.body, { status: r.status, headers: { ...cors, 'Content-Type': r.headers.get('content-type') || 'image/jpeg', ...(r.ok ? cache(604800) : {}) } });
    }

    case '/api/tmdb': {
      if (!key) return Response.json({ error: 'no TMDB key configured' }, { status: 503, headers: cors });
      const bearer = key.length > 60;
      const get = async (path, params = {}) => {
        const q = new URLSearchParams(params);
        if (!bearer) q.set('api_key', key);
        let lastErr;
        for (const host of TMDB_HOSTS) {
          try {
            const r = await fetch(`${host}/3${path}?${q}`, { headers: bearer ? { Authorization: `Bearer ${key}` } : {}, ...cf(86400) });
            if (!r.ok) throw new Error(`TMDB HTTP ${r.status}`);
            return await r.json();
          } catch (e) { lastErr = e; }
        }
        throw lastErr;
      };
      const title = (url.searchParams.get('title') || '').slice(0, 200);
      const year = parseInt(url.searchParams.get('year'), 10) || null;
      const id = (url.searchParams.get('id') || '').replace(/\D/g, '');
      try {
        let path = null;
        if (id) path = (await get(`/movie/${id}`)).poster_path || null;
        if (!path && title) {
          path = pick((await get('/search/movie', { query: title, include_adult: 'false', ...(year ? { year } : {}) })).results, title, year);
          if (!path && year) path = pick((await get('/search/movie', { query: title, include_adult: 'false' })).results, title, year);
        }
        return Response.json({ path }, { headers: { ...cors, ...cache(86400) } });
      } catch (e) {
        return Response.json({ error: e.message }, { status: 502, headers: cors });
      }
    }

    case '/api/store':
      return handleStore(request, url, storage);
  }
  return null;
}

function pick(results = [], title, year) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const t = norm(title);
  const withPoster = results.filter((r) => r.poster_path);
  const yr = (r) => parseInt((r.release_date || '').slice(0, 4), 10);
  const exact = withPoster.find((r) => (norm(r.title) === t || norm(r.original_title) === t) && (!year || Math.abs(yr(r) - year) <= 1));
  return (exact || withPoster[0])?.poster_path || null;
}

async function sha256(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// The first save of a username hands back an edit token, which the uploader's browser keeps.
// Only its SHA-256 hash is stored, and later saves must present the token, so strangers can't
// overwrite your store.
const fail = (status, error) => Response.json({ error }, { status, headers: cors });

async function handleStore(request, url, storage) {
  const u = (url.searchParams.get('u') || '').toLowerCase();
  if (!/^[a-z0-9_]{1,40}$/.test(u)) return fail(400, 'bad username');
  if (!storage) {
    if (request.method === 'POST') return fail(503, 'sharing isn\'t set up on this site yet (no storage connected)');
    return fail(404, 'no saved store');
  }
  try {
    if (request.method === 'POST') {
      // the browser gzips the store so big libraries fit under the host's upload limit
      const body = request.headers.get('X-Body-Encoding') === 'gzip'
        ? await new Response(request.body.pipeThrough(new DecompressionStream('gzip'))).text()
        : await request.text();
      if (body.length > 25_000_000) return fail(413, 'store is too big to share');
      let data;
      try { data = JSON.parse(body); } catch { return fail(400, 'bad json'); }
      if (!Array.isArray(data.films)) return fail(400, 'bad store');
      const ownerHash = await storage.get(`owner-${u}`);
      const given = request.headers.get('X-Store-Token') || '';
      if (ownerHash && ownerHash !== (await sha256(given))) return fail(403, 'this username was already shared from another browser');
      let token = null;
      if (!ownerHash) { token = crypto.randomUUID(); await storage.put(`owner-${u}`, await sha256(token)); }
      await storage.put(`store-${u}`, body);
      return Response.json({ ok: true, ...(token ? { token } : {}) }, { headers: cors });
    }
    const val = await storage.get(`store-${u}`);
    if (!val) return fail(404, 'no saved store');
    return new Response(val, { headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('store error:', e);
    return fail(500, `storage error: ${e?.message || e}`);
  }
}
