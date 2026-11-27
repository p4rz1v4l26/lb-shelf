// Lb-Shelf local server: serves the app and proxies Letterboxd RSS + poster images.
// Zero dependencies. Run:  node server.js   then open http://localhost:5173
import http from 'node:http';
import { readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT) || 5173;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const IMG_HOSTS = /(^|\.)tmdb\.org$/i; // TMDB posters only
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};
const rssCache = new Map(); // username -> {at, body, status}

// TMDB key: environment variable, or a .env file next to this script (TMDB_API_KEY=...)
function loadEnv() {
  const p = join(ROOT, '.env');
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnv();
let TMDB_KEY = (process.env.TMDB_API_KEY || process.env.TMDB_TOKEN || '').trim();
// api.tmdb.org is TMDB's own alternate domain; it sometimes gets through when api.themoviedb.org is blocked
const TMDB_HOSTS = ['https://api.themoviedb.org', 'https://api.tmdb.org'];
let tmdbHost = TMDB_HOSTS[0];
let tmdbStatus = TMDB_KEY ? 'checking' : 'none'; // none | checking | ok | bad_key | unreachable
const STORES = join(ROOT, 'stores');
const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) || process.env.ALLOW_REMOTE_SAVE === '1';
const CACHE_FILE = join(ROOT, '.tmdb-cache.json');
let tmdbCache = {};
try { tmdbCache = JSON.parse(readFileSync(CACHE_FILE, 'utf8')); } catch {}
let cacheTimer = null;
const saveTmdbCache = () => { clearTimeout(cacheTimer); cacheTimer = setTimeout(() => writeFile(CACHE_FILE, JSON.stringify(tmdbCache)).catch(() => {}), 2000); };

async function tmdbGet(path, params = {}, host = tmdbHost, key = TMDB_KEY) {
  const bearer = key.length > 60;
  const q = new URLSearchParams(params);
  if (!bearer) q.set('api_key', key);
  const r = await fetch(`${host}/3${path}?${q}`, { headers: bearer ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(8000) });
  if (r.status === 401) throw new Error('TMDB rejected the API key');
  if (!r.ok) throw new Error(`TMDB HTTP ${r.status}`);
  return r.json();
}

/** Works out whether the key is good and which TMDB host this network can reach. */
async function checkTmdb(key = TMDB_KEY) {
  if (!key) return 'none';
  let sawAuthError = false;
  for (const host of TMDB_HOSTS) {
    try {
      await tmdbGet('/configuration', {}, host, key);
      tmdbHost = host;
      return 'ok';
    } catch (e) {
      if (/rejected the API key/.test(e.message)) sawAuthError = true;
    }
  }
  return sawAuthError ? 'bad_key' : 'unreachable';
}

async function saveEnvKey(key) {
  const p = join(ROOT, '.env');
  let lines = [];
  try { lines = readFileSync(p, 'utf8').split(/\r?\n/).filter((l) => l && !/^\s*TMDB_API_KEY\s*=/.test(l)); } catch {}
  lines.push(`TMDB_API_KEY=${key}`);
  await writeFile(p, lines.join('\n') + '\n');
}

function readBody(req, limit, raw = false) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { const b = Buffer.concat(chunks); resolve(raw ? b : b.toString('utf8')); });
    req.on('error', reject);
  });
}

async function handleKey(req, res) {
  if (!isLocal(req)) return send(res, 403, JSON.stringify({ error: 'only from this computer' }), { 'Content-Type': 'application/json' });
  try {
    const { key } = JSON.parse(await readBody(req, 10_000));
    const k = String(key || '').trim();
    if (!/^[A-Za-z0-9._-]{16,600}$/.test(k)) return send(res, 400, JSON.stringify({ status: 'bad_key' }), { 'Content-Type': 'application/json' });
    const status = await checkTmdb(k);
    if (status !== 'bad_key') { TMDB_KEY = k; tmdbStatus = status; await saveEnvKey(k); tmdbCache = Object.fromEntries(Object.entries(tmdbCache).filter(([, v]) => v)); }
    console.log(`  TMDB key ${status === 'bad_key' ? 'rejected' : 'saved to .env'} (${status})`);
    send(res, 200, JSON.stringify({ status }), { 'Content-Type': 'application/json' });
  } catch (e) {
    send(res, 400, JSON.stringify({ error: e.message }), { 'Content-Type': 'application/json' });
  }
}

async function handleStore(req, res, u) {
  if (!/^[A-Za-z0-9_]{1,40}$/.test(u || '')) return send(res, 400, 'bad username');
  const file = join(STORES, `${u.toLowerCase()}.json`);
  if (req.method === 'POST') {
    if (!isLocal(req)) return send(res, 403, 'saving is only allowed from this computer');
    try {
      let body = await readBody(req, 40_000_000, true);
      body = (req.headers['x-body-encoding'] === 'gzip' ? gunzipSync(body) : body).toString('utf8');
      const data = JSON.parse(body);
      if (!Array.isArray(data.films)) return send(res, 400, 'bad store');
      await mkdir(STORES, { recursive: true });
      await writeFile(file, JSON.stringify(data));
      return send(res, 200, JSON.stringify({ ok: true }), { 'Content-Type': 'application/json' });
    } catch (e) { return send(res, 400, e.message); }
  }
  try {
    const body = await readFile(file);
    send(res, 200, body, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
  } catch { send(res, 404, 'no saved store'); }
}

function pickResult(results = [], title, year) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const t = norm(title);
  const withPoster = results.filter((r) => r.poster_path);
  const yr = (r) => parseInt((r.release_date || '').slice(0, 4), 10);
  const exact = withPoster.find((r) => (norm(r.title) === t || norm(r.original_title) === t) && (!year || Math.abs(yr(r) - year) <= 1));
  return (exact || withPoster[0])?.poster_path || null;
}

async function handleTmdb(res, sp) {
  if (tmdbStatus !== 'ok') return send(res, 503, JSON.stringify({ error: `TMDB ${tmdbStatus}` }), { 'Content-Type': 'application/json' });
  const title = (sp.get('title') || '').slice(0, 200), year = parseInt(sp.get('year'), 10) || null, id = (sp.get('id') || '').replace(/\D/g, '');
  const key = id ? `id:${id}` : `${title.toLowerCase()}|${year ?? ''}`;
  if (key in tmdbCache) return send(res, 200, JSON.stringify({ path: tmdbCache[key] }), { 'Content-Type': 'application/json' });
  try {
    let path = null;
    if (id) path = (await tmdbGet(`/movie/${id}`)).poster_path || null;
    if (!path && title) {
      path = pickResult((await tmdbGet('/search/movie', { query: title, include_adult: 'false', ...(year ? { year } : {}) })).results, title, year);
      if (!path && year) path = pickResult((await tmdbGet('/search/movie', { query: title, include_adult: 'false' })).results, title, year);
    }
    tmdbCache[key] = path; saveTmdbCache();
    send(res, 200, JSON.stringify({ path }), { 'Content-Type': 'application/json' });
  } catch (e) {
    console.warn('  TMDB:', e.message);
    if (/rejected the API key/.test(e.message)) tmdbStatus = 'bad_key';
    send(res, 502, JSON.stringify({ error: e.message }), { 'Content-Type': 'application/json' });
  }
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Access-Control-Allow-Origin': '*', ...headers });
  res.end(body);
}

async function handleRss(res, u) {
  if (!/^[A-Za-z0-9_]{1,40}$/.test(u || '')) return send(res, 400, 'bad username');
  const key = u.toLowerCase();
  const hit = rssCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return send(res, hit.status, hit.body, { 'Content-Type': 'application/rss+xml; charset=utf-8' });
  try {
    const r = await fetch(`https://letterboxd.com/${encodeURIComponent(u)}/rss/`, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml,text/xml;q=0.9,*/*;q=0.8' } });
    const body = await r.text();
    const status = r.ok ? 200 : r.status === 404 ? 404 : 502;
    if (r.ok || r.status === 404) rssCache.set(key, { at: Date.now(), body, status });
    send(res, status, body, { 'Content-Type': 'application/rss+xml; charset=utf-8' });
  } catch (e) {
    send(res, 502, `upstream error: ${e.message}`);
  }
}

async function handleImg(res, raw) {
  let url;
  try { url = new URL(raw); } catch { return send(res, 400, 'bad url'); }
  if (url.protocol !== 'https:' || !IMG_HOSTS.test(url.hostname)) return send(res, 403, 'host not allowed');
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Referer: 'https://letterboxd.com/' } });
    if (!r.ok) return send(res, r.status, 'upstream error');
    const buf = Buffer.from(await r.arrayBuffer());
    send(res, 200, buf, { 'Content-Type': r.headers.get('content-type') || 'image/jpeg', 'Cache-Control': 'public, max-age=604800' });
  } catch (e) {
    send(res, 502, `upstream error: ${e.message}`);
  }
}

async function handleStatic(res, pathname) {
  let p = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  if (p.endsWith('/')) p += 'index.html';
  const file = join(ROOT, p);
  if (!file.startsWith(ROOT) || /(^|[/\\])(server\.js|worker|\.env|\.tmdb-cache\.json|stores)([/\\]|$)/.test(p.slice(1))) return send(res, 404, 'not found');
  try {
    const s = await stat(file);
    if (!s.isFile()) return send(res, 404, 'not found');
    const body = await readFile(file);
    send(res, 200, body, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  } catch {
    send(res, 404, 'not found');
  }
}

http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/api/rss') return handleRss(res, url.searchParams.get('u'));
  if (url.pathname === '/api/img') return handleImg(res, url.searchParams.get('url'));
  if (url.pathname === '/api/tmdb') return handleTmdb(res, url.searchParams);
  if (url.pathname === '/api/tmdb-key' && req.method === 'POST') return handleKey(req, res);
  if (url.pathname === '/api/store') return handleStore(req, res, url.searchParams.get('u'));
  if (url.pathname === '/api/config') return send(res, 200, JSON.stringify({ tmdb: tmdbStatus === 'ok', tmdbStatus, store: true }), { 'Content-Type': 'application/json' });
  return handleStatic(res, url.pathname);
}).listen(PORT, async () => {
  console.log(`\n  📼  Lb-Shelf is open:  http://localhost:${PORT}`);
  if (!TMDB_KEY) { console.log('      Posters: no TMDB key yet. Paste one in the lobby, or add TMDB_API_KEY=... to .env\n'); return; }
  tmdbStatus = await checkTmdb();
  console.log({
    ok: `      Posters: TMDB ✓ (${tmdbHost.replace('https://', '')})\n`,
    bad_key: '      Posters: TMDB rejected the key in .env. Check it at themoviedb.org → Settings → API\n',
    unreachable: '      Posters: can\'t reach TMDB from this network. Some Indian ISPs block it; set DNS to 1.1.1.1 / 8.8.8.8 or use a VPN, then restart.\n',
  }[tmdbStatus]);
});
