// One place that gets a poster for a film, and keeps trying when the network hiccups.
//  1. Look the film up on TMDB (queued, a few at a time, retried if TMDB or the server is busy).
//  2. Load the image straight from TMDB's CDN; if this network can't reach it, switch to the proxy.
//  3. Failed loads are retried with a short back-off instead of being remembered as failures.
import { getImage, requestImage } from './covers.js';
import { posterUrl, proxiedImage, resolvePoster, tmdbAvailable, markTmdbDirectBroken } from './data.js';

const SIZES = ['w500', 'w342', 'w185'];
const isTmdb = (u) => /^https:\/\/image\.tmdb\.org\//.test(u || '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The best already-loaded image for a film, at any size (so the shelf can reuse the big one). */
export function bestImage(film) {
  for (const s of SIZES) {
    const u = proxiedImage(posterUrl(film, s));
    const img = u && getImage(u);
    if (img) return img;
  }
  return null;
}

// --- TMDB lookups, max 8 at a time, nearest first ---
const lookupQueue = [];
let lookupsActive = 0;
const lookups = new Map(); // film.id -> promise

function lookup(film, priority) {
  if (film.tmdbPath || film._tmdbNone) return Promise.resolve(film.tmdbPath || null);
  if (lookups.has(film.id)) return lookups.get(film.id);
  const p = new Promise((resolve) => { lookupQueue.push({ film, priority, resolve, tries: 0 }); pumpLookups(); });
  lookups.set(film.id, p);
  p.then(() => lookups.delete(film.id));
  return p;
}

function pumpLookups() {
  while (lookupsActive < 8 && lookupQueue.length) {
    lookupQueue.sort((a, b) => a.priority - b.priority);
    const job = lookupQueue.shift();
    lookupsActive++;
    resolvePoster(job.film).then(async (path) => {
      lookupsActive--;
      if (path === undefined && job.tries < 3) { // busy or offline: try again shortly
        job.tries++;
        await sleep(1500 * job.tries + Math.random() * 1000);
        lookupQueue.push(job);
      } else {
        if (path === null) job.film._tmdbNone = true;
        job.resolve(path || null);
      }
      pumpLookups();
    });
  }
}

/** Resolves to an Image (or null if there's truly no poster). */
export async function loadPoster(film, size = 'w185', priority = 0) {
  if (tmdbAvailable() && !film.tmdbPath && !film._tmdbNone) await lookup(film, priority);
  for (let attempt = 0; attempt < 5; attempt++) {
    const raw = posterUrl(film, size);
    if (!raw) return null;
    const url = proxiedImage(raw);
    if (!url) return null;
    const img = await requestImage(url, priority);
    if (img) return img;
    if (isTmdb(raw) && url === raw) { markTmdbDirectBroken(); continue; } // CDN blocked here: use the proxy
    await sleep(1200 * (attempt + 1) + Math.random() * 800);
  }
  return null;
}
