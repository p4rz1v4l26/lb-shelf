// Vercel: every /api/*.js file routes here. Saved stores go to Vercel Blob when a Blob store is connected.
// Works with both private and public Blob stores (it tries private first and remembers what the store accepts).
import { handleApi } from './_core.js';

let blob = null;
let access = process.env.BLOB_ACCESS === 'public' || process.env.BLOB_ACCESS === 'private' ? process.env.BLOB_ACCESS : null;
const other = (a) => (a === 'private' ? 'public' : 'private');
const accessMismatch = (e) => /access|private|public/i.test(e?.message || '');

async function blobStorage() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  if (!blob) {
    const sdk = await import('@vercel/blob');
    const path = (key) => `shelf-life/${key}.json`;
    const read = async (key, mode) => {
      const res = await sdk.get(path(key), { access: mode, useCache: false });
      if (!res || !res.stream) return null;
      return await new Response(res.stream).text();
    };
    const write = (key, value, mode) => sdk.put(path(key), value, {
      access: mode, addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60,
    });
    blob = {
      async get(key) {
        const first = access || 'private';
        try { return await read(key, first); }
        catch (e) {
          if (/does not exist|not found/i.test(e?.message || '')) return null;
          if (access || !accessMismatch(e)) throw e;
          try { const v = await read(key, other(first)); access = other(first); return v; }
          catch (e2) { if (/does not exist|not found/i.test(e2?.message || '')) return null; throw e2; }
        }
      },
      async put(key, value) {
        const first = access || 'private';
        try { await write(key, value, first); access = first; }
        catch (e) {
          if (access || !accessMismatch(e)) throw e;
          await write(key, value, other(first)); access = other(first);
        }
      },
    };
  }
  return blob;
}

export async function vercelHandler(request) {
  const res = await handleApi(request, { env: process.env, storage: await blobStorage(), platform: 'vercel' });
  return res || new Response('Not found', { status: 404 });
}
