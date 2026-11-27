// Data loading: Letterboxd RSS (by username), Letterboxd export (zip / CSVs), and the demo store.
import { unzipSync, strFromU8 } from 'fflate';

/** @typedef {{id:string,title:string,year:number|null,rating:number|null,watchedDate:string|null,
 *  rewatch:boolean,liked:boolean,review:string,uri:string|null,poster:string|null,tmdbId:string|null,watchCount:number}} Film */

const keyOf = (title, year) => `${String(title).trim().toLowerCase()}|${year ?? ''}`;

function blankFilm(title, year) {
  return {
    id: keyOf(title, year), title: String(title).trim(), year: year ? Number(year) : null,
    rating: null, watchedDate: null, rewatch: false, liked: false, review: '',
    uri: null, poster: null, tmdbId: null, watchCount: 0,
  };
}

// ---------- API base (server.js same-origin, or a deployed worker) ----------
export function apiBase() {
  let custom = '';
  try { custom = localStorage.getItem('sl_proxy') || ''; } catch {}
  custom = custom.trim().replace(/\/+$/, '');
  if (custom) return custom;
  if (location.protocol === 'file:') return null;
  return '';
}

// TMDB's image CDN allows cross-origin loading, so posters come straight from it (fast, and no load on
// our server). If this network can't reach it (some ISPs block TMDB), switch to our proxy for the session.
let tmdbDirectBroken = false;
try { tmdbDirectBroken = sessionStorage.getItem('sl_tmdb_direct') === 'broken'; } catch {}
export function markTmdbDirectBroken() {
  if (tmdbDirectBroken) return;
  tmdbDirectBroken = true;
  try { sessionStorage.setItem('sl_tmdb_direct', 'broken'); } catch {}
}

export function proxiedImage(url) {
  if (!url) return null;
  const isTmdb = /^https:\/\/image\.tmdb\.org\//.test(url);
  const base = apiBase();
  const canProxy = base !== null && serverCfg?.proxy !== false;
  if (isTmdb && (!tmdbDirectBroken || !canProxy)) return url;
  if (!canProxy) return null;
  return `${base}/api/img?url=${encodeURIComponent(url)}`;
}

// ---------- RSS ----------
export async function loadFromUsername(username) {
  const u = username.trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?letterboxd\.com\//i, '').replace(/\/.*$/, '');
  if (!/^[A-Za-z0-9_]{1,40}$/.test(u)) throw new Error('That doesn\'t look like a Letterboxd username.');
  const base = apiBase();
  if (base === null) throw new Error('Username search needs the little proxy. Run `node server.js` and open http://localhost:5173, or set a Proxy URL in Poster settings.');
  const [rss, saved] = await Promise.all([fetchRss(base, u).catch((e) => e), loadSavedStore(u)]);
  if (rss instanceof Error && !saved) throw rss;
  const recent = rss instanceof Error ? [] : rss;
  if (!saved && !recent.length) throw new Error(`@${u} has no public diary entries yet.`);
  if (!saved) {
    // remember what we've seen (in this browser only), so the store grows a little every visit
    saveStore(u, recent, 'rss');
    return { username: u, films: recent, favorites: [], source: 'rss', shared: false };
  }
  const { films, added } = mergeFilms(saved.films, recent);
  const shared = saved.where === 'server';
  if (added) saveStore(u, films, saved.source, saved.favorites || [], { share: shared });
  return { username: u, films, favorites: saved.favorites || [], source: saved.source === 'export' ? 'saved' : 'rss', added, shared, savedAt: saved.savedAt };
}

async function fetchRss(base, u) {
  let res;
  try { res = await fetch(`${base}/api/rss?u=${encodeURIComponent(u)}`); }
  catch { throw new Error('Couldn\'t reach the proxy. Is server.js running?'); }
  if (res.status === 404) throw new Error(`No Letterboxd member called “${u}”.`);
  if (!res.ok) throw new Error(`Letterboxd didn't answer (HTTP ${res.status}). Try again in a moment.`);
  return parseRss(await res.text());
}

// ---------- saved stores (full history kept by username) ----------
const clean = (films) => films.map(({ _tmdbTried, _noTmdbImg, _tmdbNone, ...f }) => f);

/** Saves a store in this browser. With share: true, also sends a copy to the site so the username opens it for anyone. */
export async function saveStore(username, films, source, favorites = [], { share = false } = {}) {
  if (!username) return false;
  const body = JSON.stringify({ username, source, favorites, savedAt: new Date().toISOString(), films: clean(films) });
  let local = false;
  try { localStorage.setItem(`sl_store_${username.toLowerCase()}`, body); local = true; } catch {}
  if (!share) return local;
  saveStore.lastError = '';
  const base = apiBase();
  if (base === null) { saveStore.lastError = 'sharing needs server.js or a hosted site'; return false; }
  try {
    const tk = `sl_token_${username.toLowerCase()}`;
    let token = '';
    try { token = localStorage.getItem(tk) || ''; } catch {}
    // gzip the store (≈10× smaller) so big libraries fit under the host's upload limit
    let payload = body, enc = '';
    if (typeof CompressionStream !== 'undefined') {
      payload = await new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
      enc = 'gzip';
    }
    const r = await fetch(`${base}/api/store?u=${encodeURIComponent(username)}`, {
      method: 'POST', body: payload,
      headers: { 'Content-Type': 'application/json', 'X-Store-Token': token, ...(enc ? { 'X-Body-Encoding': enc } : {}) },
    });
    if (r.ok) {
      // the first share of a username hands back an edit token, kept in this browser
      const j = await r.json().catch(() => null);
      if (j?.token) try { localStorage.setItem(tk, j.token); } catch {}
      return true;
    }
    const text = await r.text().catch(() => '');
    let msg = '';
    try { msg = JSON.parse(text).error || ''; } catch { msg = text.slice(0, 120); }
    saveStore.lastError = msg || `HTTP ${r.status}`;
  } catch (e) {
    saveStore.lastError = `couldn't reach the site (${e.message})`;
  }
  console.warn('Sharing failed:', saveStore.lastError);
  return false;
}

export async function loadSavedStore(username) {
  // this browser's own copy first, then a copy shared on the site
  let local = null, remote = null;
  try { const s = localStorage.getItem(`sl_store_${username.toLowerCase()}`); if (s) local = { ...JSON.parse(s), where: 'local' }; } catch {}
  const base = apiBase();
  if (base !== null) {
    try {
      const r = await fetch(`${base}/api/store?u=${encodeURIComponent(username)}`);
      if (r.ok) remote = { ...(await r.json()), where: 'server' };
    } catch {}
  }
  if (local && remote) {
    // a browser-only store built from RSS shouldn't hide a fuller shared export
    if (local.source === 'rss' && remote.source === 'export') return remote;
    return (local.savedAt || '') >= (remote.savedAt || '') ? { ...local, where: 'server' } : remote;
  }
  return local || remote;
}

/** Fold recent RSS entries into a saved history. */
export function mergeFilms(base, recent) {
  const map = new Map(base.map((f) => [f.id, { ...f }]));
  let added = 0;
  for (const r of recent) {
    const f = map.get(r.id);
    if (!f) { map.set(r.id, { ...r }); added++; continue; }
    if (r.watchedDate && (!f.watchedDate || r.watchedDate > f.watchedDate)) {
      if (f.watchedDate) f.rewatch = true;
      f.watchedDate = r.watchedDate;
      if (r.rating) f.rating = r.rating;
      if (r.review) f.review = r.review;
    }
    if (!f.rating && r.rating) f.rating = r.rating;
    if (!f.review && r.review) f.review = r.review;
    f.liked = f.liked || r.liked;
    f.rewatch = f.rewatch || r.rewatch;
    f.watchCount = Math.max(f.watchCount || 1, r.watchCount || 1);
    f.tmdbId = f.tmdbId || r.tmdbId;
    if (r.uri && !/boxd\.it/.test(r.uri)) f.uri = f.uri || r.uri;
  }
  return { films: [...map.values()], added };
}

export function parseRss(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Couldn\'t read that RSS feed.');
  const txt = (el, tag) => el.getElementsByTagName(tag)[0]?.textContent?.trim() ?? '';
  const map = new Map();
  for (const item of doc.getElementsByTagName('item')) {
    const title = txt(item, 'letterboxd:filmTitle');
    if (!title) continue; // lists etc.
    const year = parseInt(txt(item, 'letterboxd:filmYear'), 10) || null;
    const id = keyOf(title, year);
    const existing = map.get(id);
    const rating = parseFloat(txt(item, 'letterboxd:memberRating'));
    const watched = txt(item, 'letterboxd:watchedDate') || null;
    const desc = txt(item, 'description');
    const html = new DOMParser().parseFromString(desc, 'text/html');
    const review = [...html.querySelectorAll('p')]
      .map((p) => p.textContent.trim())
      .filter((t) => t && !/^(Re)?[Ww]atched on /.test(t) && !/^This review may contain spoilers/.test(t))
      .join('\n\n');
    if (existing) { // RSS is newest-first: keep newest data, count rewatches
      existing.watchCount++;
      existing.rewatch = true;
      if (!existing.review && review) existing.review = review;
      continue;
    }
    const f = blankFilm(title, year);
    f.rating = Number.isFinite(rating) && rating > 0 ? rating : null;
    f.watchedDate = watched;
    f.rewatch = txt(item, 'letterboxd:rewatch') === 'Yes';
    f.liked = txt(item, 'letterboxd:memberLike') === 'Yes';
    f.review = review;
    f.uri = txt(item, 'link') || null;
    f.tmdbId = txt(item, 'tmdb:movieId') || null;
    f.watchCount = 1;
    map.set(id, f);
  }
  return [...map.values()];
}

// ---------- CSV ----------
export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else q = false;
      } else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

function kindOf(name, rows) {
  const n = name.toLowerCase().split('/').pop();
  const cols = rows.length ? Object.keys(rows[0]) : [];
  if (n === 'profile.csv') return 'profile';
  if (name.toLowerCase().includes('likes/') && n === 'films.csv') return 'likes';
  if (n === 'reviews.csv' || cols.includes('Review')) return 'reviews';
  if (n === 'diary.csv' || cols.includes('Watched Date')) return 'diary';
  if (n === 'ratings.csv') return 'ratings';
  if (n === 'watched.csv') return 'watched';
  if (n === 'watchlist.csv') return 'skip';
  if (cols.includes('Rating') && cols.includes('Name')) return 'ratings';
  if (cols.includes('Name') && cols.includes('Year') && !name.includes('/')) return 'watched';
  return 'skip';
}

/** files: array of {name, text} */
export function buildFromExport(files) {
  const map = new Map();
  let username = null, favRaw = [];
  const get = (r) => {
    const title = r.Name?.trim();
    if (!title) return null;
    const year = parseInt(r.Year, 10) || null;
    const id = keyOf(title, year);
    if (!map.has(id)) map.set(id, blankFilm(title, year));
    return map.get(id);
  };
  const parsed = files.map((f) => {
    const rows = parseCsv(f.text);
    return { name: f.name, rows, kind: kindOf(f.name, rows) };
  });
  const order = ['profile', 'watched', 'ratings', 'diary', 'reviews', 'likes'];
  parsed.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));

  for (const { rows, kind } of parsed) {
    if (kind === 'profile') {
      const p = rows[0] || {};
      username = p.Username || null;
      // "Favorite Films": the four films pinned to the profile, as Letterboxd URIs
      const favCol = Object.keys(p).find((k) => /favou?rite/i.test(k));
      if (favCol && p[favCol]) favRaw = p[favCol].split(/\s*,\s*/).filter(Boolean);
      continue;
    }
    if (kind === 'skip') continue;
    for (const r of rows) {
      const f = get(r);
      if (!f) continue;
      const rating = parseFloat(r.Rating);
      if (kind === 'watched') {
        f.uri = f.uri || r['Letterboxd URI'] || null;
        if (!f.watchedDate && r.Date) f.watchedDate = r.Date;
      } else if (kind === 'ratings') {
        if (Number.isFinite(rating) && rating > 0) f.rating = rating;
        f.uri = f.uri || r['Letterboxd URI'] || null;
        if (!f.watchedDate && r.Date) f.watchedDate = r.Date;
      } else if (kind === 'diary' || kind === 'reviews') {
        const wd = r['Watched Date'] || r.Date || null;
        if (kind === 'diary') {
          f.watchCount++;
          if (f.watchCount > 1 || r.Rewatch === 'Yes') f.rewatch = true;
        }
        // diary dates beat the "logged on" dates from watched/ratings.csv
        if (wd && (!f._diary || wd > f.watchedDate)) { f.watchedDate = wd; f._diary = true; }
        if (f.rating == null && Number.isFinite(rating) && rating > 0) f.rating = rating;
        if (kind === 'reviews' && r.Review) f.review = r.Review.trim();
        if (!f.uri && r['Letterboxd URI']) f.uri = r['Letterboxd URI'];
      } else if (kind === 'likes') {
        f.liked = true;
      }
    }
  }
  const films = [...map.values()].map((f) => { delete f._diary; f.watchCount = Math.max(1, f.watchCount); return f; });
  if (!films.length) throw new Error('Couldn\'t find any films in those files. Drop the whole export .zip, or watched.csv / ratings.csv / diary.csv.');
  const norm = (u) => String(u).trim().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').toLowerCase();
  const favorites = favRaw.map((v) => {
    const n = norm(v);
    const hit = films.find((f) => f.uri && norm(f.uri) === n) || films.find((f) => f.title.toLowerCase() === String(v).trim().toLowerCase());
    return hit?.id;
  }).filter(Boolean).slice(0, 4);
  return { username, films, favorites, source: 'export' };
}

export async function loadFromFiles(fileList) {
  const out = [];
  for (const file of fileList) {
    if (/\.zip$/i.test(file.name)) {
      const buf = new Uint8Array(await file.arrayBuffer());
      let entries;
      try { entries = unzipSync(buf, { filter: (f) => /\.csv$/i.test(f.name) && !/(^|\/)(deleted|orphaned)\//i.test(f.name) }); }
      catch { throw new Error('That zip couldn\'t be opened.'); }
      for (const [name, data] of Object.entries(entries)) out.push({ name, text: strFromU8(data) });
    } else if (/\.csv$/i.test(file.name)) {
      out.push({ name: file.name, text: await file.text() });
    }
  }
  if (!out.length) throw new Error('Drop a .zip or .csv file from your Letterboxd export.');
  return buildFromExport(out);
}

// ---------- TMDB posters ----------
// Posters come from TMDB whenever we can reach it: through the proxy (key kept server-side in .env),
// or straight from the browser with a key pasted into Poster settings. Without TMDB, tapes get generated covers.
const TMDB_CACHE_KEY = 'sl_tmdb_cache_v2';
let tmdbCache = null;
function cache() {
  if (!tmdbCache) {
    try { tmdbCache = JSON.parse(localStorage.getItem(TMDB_CACHE_KEY) || '{}'); } catch { tmdbCache = {}; }
  }
  return tmdbCache;
}
let saveTimer = null;
function saveCache() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { localStorage.setItem(TMDB_CACHE_KEY, JSON.stringify(tmdbCache)); } catch {} }, 1000);
}

export function tmdbKey() {
  try { return (localStorage.getItem('sl_tmdb') || '').trim(); } catch { return ''; }
}

let serverCfg = null, cfgPromise = null;
export function serverConfig(refresh = false) {
  if (cfgPromise && !refresh) return cfgPromise;
  cfgPromise = (async () => {
    const base = apiBase();
    let cfg = { tmdb: false, proxy: false, store: false };
    if (base !== null) {
      try {
        const r = await fetch(`${base}/api/config`);
        if (r.ok) cfg = { ...(await r.json()), proxy: true };
      } catch {}
    }
    serverCfg = cfg;
    return cfg;
  })();
  return cfgPromise;
}

/** Send a TMDB key to the local server, which checks it and saves it to .env. */
export async function saveServerKey(key) {
  const r = await fetch(`${apiBase()}/api/tmdb-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) });
  const j = await r.json().catch(() => ({}));
  await serverConfig(true);
  return j;
}
export function tmdbAvailable() { return serverCfg?.proxy ? !!serverCfg.tmdb : !!tmdbKey(); }

export function posterUrl(film, size = 'w185') {
  // posters come only from TMDB (credited in the lobby); no copies of Letterboxd's images
  if (film.tmdbPath) return `https://image.tmdb.org/t/p/${size}${film.tmdbPath}`;
  return null;
}

let clientDead = false;
async function clientLookup(film, key) {
  const bearer = key.length > 60;
  const opts = bearer ? { headers: { Authorization: `Bearer ${key}` } } : undefined;
  const withKey = (p) => { if (!bearer) p.set('api_key', key); return p; };
  if (film.tmdbId) {
    const r = await fetch(`https://api.themoviedb.org/3/movie/${film.tmdbId}?${withKey(new URLSearchParams())}`, opts);
    if (r.status === 401) { clientDead = true; return null; }
    if (r.ok) { const j = await r.json(); if (j.poster_path) return j.poster_path; }
  }
  const search = async (year) => {
    const p = withKey(new URLSearchParams({ query: film.title, include_adult: 'false' }));
    if (year) p.set('year', String(year));
    const r = await fetch(`https://api.themoviedb.org/3/search/movie?${p}`, opts);
    if (r.status === 401) { clientDead = true; return null; }
    if (!r.ok) return null;
    return pickResult((await r.json()).results, film);
  };
  return (await search(film.year)) ?? (film.year ? await search(null) : null);
}

export function pickResult(results = [], film) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const t = norm(film.title);
  const withPoster = results.filter((r) => r.poster_path);
  const yr = (r) => parseInt((r.release_date || '').slice(0, 4), 10);
  const exact = withPoster.find((r) => (norm(r.title) === t || norm(r.original_title) === t) && (!film.year || Math.abs(yr(r) - film.year) <= 1));
  return (exact || withPoster[0])?.poster_path || null;
}

/** Resolves film.tmdbPath. Returns the path, null when TMDB has no poster, or undefined when the lookup
 *  failed for now (busy, offline) so the caller can retry. Answers are cached in localStorage. */
export async function resolvePoster(film) {
  const c = cache();
  if (film.id in c) { film.tmdbPath = c[film.id]; return c[film.id]; }
  let path = null;
  try {
    const cfg = await serverConfig();
    if (cfg.proxy && !cfg.tmdb) return null;
    if (cfg.tmdb) {
      const p = new URLSearchParams({ title: film.title });
      if (film.year) p.set('year', String(film.year));
      if (film.tmdbId) p.set('id', film.tmdbId);
      const r = await fetch(`${apiBase()}/api/tmdb?${p}`);
      if (!r.ok) return undefined; // don't cache failures
      path = (await r.json()).path || null;
    } else {
      const key = tmdbKey();
      if (!key || clientDead) return null;
      path = await clientLookup(film, key);
      if (clientDead) return null;
    }
  } catch { return undefined; }
  c[film.id] = path;
  saveCache();
  film.tmdbPath = path;
  return path;
}

// ---------- Grouping ----------
export const GROUPINGS = ['rating', 'decade', 'watched', 'alpha'];

const sortTitle = (t) => t.replace(/^(the|a|an)\s+/i, '').toLowerCase();
const byTitle = (a, b) => sortTitle(a.title).localeCompare(sortTitle(b.title));
const byWatchedDesc = (a, b) => (b.watchedDate || '').localeCompare(a.watchedDate || '') || byTitle(a, b);

/** returns [{key, label:{kind,value,text}, films:[...]}] */
export function groupFilms(films, mode) {
  const groups = new Map();
  const add = (key, label, f) => {
    if (!groups.has(key)) groups.set(key, { key, label, films: [] });
    groups.get(key).films.push(f);
  };
  for (const f of films) {
    if (mode === 'rating') {
      if (f.rating) add(`r${f.rating}`, { kind: 'stars', value: f.rating, jp: `評価 ${f.rating}` }, f);
      else add('r0', { kind: 'text', text: 'UNRATED', jp: '未評価' }, f);
    } else if (mode === 'decade') {
      if (f.year) { const d = Math.floor(f.year / 10) * 10; add(`d${d}`, { kind: 'text', text: `${d}s`, jp: `${d}年代` }, f); }
      else add('d9999', { kind: 'text', text: 'UNDATED', jp: '年代不明' }, f);
    } else if (mode === 'watched') {
      const y = f.watchedDate?.slice(0, 4);
      if (y) add(`w${y}`, { kind: 'text', text: `WATCHED ${y}`, jp: `${y}年に鑑賞` }, f);
      else add('w0000', { kind: 'text', text: 'SOMETIME', jp: '日付なし' }, f);
    } else {
      const ch = sortTitle(f.title).charAt(0).toUpperCase();
      const k = /[A-Z]/.test(ch) ? ch : '#';
      add(`a${k}`, { kind: 'text', text: k, jp: 'タイトル順' }, f);
    }
  }
  let list = [...groups.values()];
  if (mode === 'rating') {
    list.sort((a, b) => (b.label.value || 0) - (a.label.value || 0));
    list.forEach((g) => g.films.sort(byWatchedDesc));
  } else if (mode === 'decade') {
    list.sort((a, b) => a.key.localeCompare(b.key));
    list.forEach((g) => g.films.sort((a, b) => (a.year || 0) - (b.year || 0) || byTitle(a, b)));
  } else if (mode === 'watched') {
    list.sort((a, b) => b.key.localeCompare(a.key));
    list.forEach((g) => g.films.sort(byWatchedDesc));
  } else {
    list.sort((a, b) => (a.key === 'a#') - (b.key === 'a#') || a.key.localeCompare(b.key));
    list.forEach((g) => g.films.sort(byTitle));
  }
  // "Just returned" — most recent watches, front of the store
  const dated = films.filter((f) => f.watchedDate);
  if (dated.length >= 8 && films.length > 20) {
    const recent = [...dated].sort(byWatchedDesc).slice(0, 13); // + divider = one full shelf row
    list.unshift({ key: 'recent', label: { kind: 'text', text: 'JUST RETURNED', jp: '返却されたばかり' }, films: recent });
  }
  return list;
}

export function stats(films) {
  const rated = films.filter((f) => f.rating);
  const avg = rated.length ? rated.reduce((s, f) => s + f.rating, 0) / rated.length : null;
  const decades = {};
  for (const f of films) if (f.year) { const d = Math.floor(f.year / 10) * 10; decades[d] = (decades[d] || 0) + 1; }
  const topDecade = Object.entries(decades).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const fives = rated.filter((f) => f.rating === 5).length;
  const reviews = films.filter((f) => f.review).length;
  const likes = films.filter((f) => f.liked).length;
  const dist = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map((r) => rated.filter((f) => f.rating === r).length);
  return { count: films.length, rated: rated.length, avg, topDecade, fives, reviews, likes, dist };
}
