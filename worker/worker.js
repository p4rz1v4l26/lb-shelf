// Cloudflare Worker: serves the app's static files (via [assets] in wrangler.toml) plus the API.
// Saved stores go to Workers KV. Deploy from the project root: npx wrangler deploy
import { handleApi } from '../api/_core.js';

const kv = (ns) => ({ get: (k) => ns.get(k), put: (k, v) => ns.put(k, v) });

export default {
  async fetch(request, env) {
    const res = await handleApi(request, { env, storage: env.STORES ? kv(env.STORES) : null, platform: 'cloudflare' });
    return res || new Response('Not found', { status: 404 });
  },
};
