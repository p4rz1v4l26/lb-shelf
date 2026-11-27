# Lb-Shelf 📼

Walk through anyone's Letterboxd like an old neighbourhood Japanese rental shop (レンタルビデオ). Every film they've logged sits face-out on wooden shelves, with TMDB poster art. Pick up a case and flip it over to see their rating, review and watch date on the back.

## Run it

```bash
node server.js
```

Then open **http://localhost:5173**. You need Node 18+; there's nothing to `npm install`.

`server.js` serves the app and also acts as a small proxy. Letterboxd's RSS feed and poster images can't be fetched directly from a browser, so the proxy fetches them for you.

## Three ways in

| | What you get |
|---|---|
| **Username** | If that member has uploaded their export here, their **full history**, topped up with new diary entries from RSS every visit. Otherwise their public RSS feed (~50 most recent entries). |
| **Export upload** | Your *entire* history. On Letterboxd go to Settings → Import & Export → Export your data, then drop the .zip on the page. It merges watched, ratings, diary, reviews and likes, and is **saved under your username**, so `?u=yourname` opens the full store from then on. |
| **Demo** | A made-up member with ~160 films, so you can look around. Link straight to it with `?demo`. |

`?u=username` in the URL opens that member's store directly, so links are shareable.

### Full history and privacy
Letterboxd's terms don't allow scraping profile pages, and the RSS feed only carries recent entries, so the full history comes from your export (letterboxd.com/settings/data → Export your data).
- **No account access:** the export has no password and doesn't connect anything to your account. Lb-Shelf only reads your films, ratings, diary, reviews, likes, username and Top 4.
- **Kept in your browser by default:** the zip is opened in the browser and the store is saved in that browser's local storage. The file itself is never uploaded; only film titles go out, to fetch posters.
- **Sharing is opt-in:** tick "Also share my store on this site" to send a copy to the site (`stores/<username>.json` locally, Blob or KV when hosted). After that, your username opens the full store for anyone, and new RSS entries keep it current.

### Posters (TMDB)
Every cover comes from TMDB. Get a free key at https://www.themoviedb.org/settings/api and paste it into the box in the lobby; either the v3 API key or the v4 read access token works. The server checks the key with TMDB and saves it to `.env`, so it stays on your machine. You can also write `TMDB_API_KEY=...` into `.env` yourself.

**In India?** Jio, Airtel and BSNL block TMDB on some connections. If the lobby says TMDB can't be reached, set your computer's DNS to 1.1.1.1 or 8.8.8.8 (or use a VPN) and restart `server.js`. The server also tries TMDB's alternate domain `api.tmdb.org` automatically. Until TMDB is reachable, tapes get generated vintage covers.

- Username mode looks films up by their TMDB id (included in the RSS feed), so matches are exact.
- Export mode searches by title and year.
- Posters load as you walk near a shelf. Lookups are cached in `.tmdb-cache.json` and in your browser, so they're instant next time.
- No key? You can paste one under **Poster settings** in the lobby instead. With no key at all, every tape gets a generated vintage cover. Lb-Shelf never copies Letterboxd's poster images.

## Controls
- **WASD / arrows**: walk · **Shift**: run · **Mouse**: look
- **Click** a case to pick it up · **Click / Space** to flip it · **Move the mouse** to turn it in your hand
- **E / Right-click**: put it back · **L**: open the film on Letterboxd
- **/** : search the shelves and walk straight to a film
- **Esc**: menu (re-sort the shelves by rating, decade, year watched or A–Z)

## The store
- Wooden shelves, warm lamps, paper lanterns, a noren curtain over the door and a 受付 counter with a CRT playing… something.
- Each section starts with a divider card. Hanging wooden boards at the front of each aisle (通路) say what's down it.
- Every tape has a rental sticker: 新作 (new), 準新作 (recent) or 旧作 (classic), based on release year.
- Five-star films with a like or a review get a handwritten POP card on the shelf (店長のおすすめ!, 名作!, …).
- While you're holding a tape, its shelf slot shows a 貸出中 (on loan) card.
- **Just returned**: the 13 most recent watches, on the first shelf.
- **Top 4 wall (マイベスト4)** by the entrance: your four Letterboxd profile favourites (read from the export's profile.csv), each with an info card covering your rating, how much of your shelf it beats, times watched, last seen, its age and your review. Hold any tape and press **T** to add it to or remove it from the wall.
- A corkboard お知らせ notice by the door shows store stats and a rating histogram.
- The store grows with the library: 50 films gets one cosy aisle, 3,000 gets six long ones.

## Hosting it for free

The same folder deploys to either **Vercel** or **Cloudflare**; pick one. Both serve the app as static files, run the API (`api/_core.js`, shared by both), and keep saved stores in their own free storage.

### Option A: Vercel (Hobby plan, free for personal projects)
```bash
cd shelf-life
npx vercel login
npx vercel                                  # first deploy: link a new project, framework "Other", no build command
npx vercel env add TMDB_API_KEY production  # paste your TMDB key
```
Then in the Vercel dashboard, open the project → **Storage** → **Create** → **Blob** and connect it to the project. That sets `BLOB_READ_WRITE_TOKEN`, which turns on saved stores.
```bash
npx vercel --prod                           # → https://shelf-life-<you>.vercel.app
```
To deploy automatically instead, push the folder to GitHub and import the repo at vercel.com/new; every push then redeploys.

Vercel notes:
- **Free limits:** Hobby includes 1M function invocations a month. Blob gives 1 GB, 10k reads and 2k writes a month; each store open costs about 2 reads, and a save happens only when new films arrive.
- **Caching:** posters and RSS are cached at Vercel's edge, so repeat visits barely touch the function quota.
- **Upload size:** shared stores are gzipped in the browser (about 50× smaller), so even huge libraries fit under Vercel's request limit.
- **Blob store type:** private or public both work; private is recommended.
- **If sharing fails:** the label at top left in the store shows the reason, e.g. no storage connected, or the username was already shared from another browser.
- **Commercial use:** the Hobby plan is for non-commercial projects only.

### Option B: Cloudflare (Workers free plan)
```bash
cd shelf-life
npx wrangler login
npx wrangler kv namespace create STORES     # paste the printed id into wrangler.toml
npx wrangler secret put TMDB_API_KEY
npx wrangler deploy                         # → https://shelf-life.<you>.workers.dev
```
- **Free limits:** 100k API requests a day (static files are free and unlimited), 1k store saves a day.

### On either host
- Anyone can upload their export, and their username opens their full store from then on.
- The first browser to save a username gets a private edit token. Only a hash of it is stored, and later saves must present the token, so nobody else can overwrite your store.
- The TMDB key lives in the host's environment settings, so visitors never see it.
- `.vercelignore` and `.assetsignore` keep `server.js`, the worker and other private files off the public site.

## Files
```
index.html, style.css     UI shell
js/main.js                renderer, controls, picking up / flipping, search, minimap
js/store.js               store layout, racks, one merged mesh + texture atlas per rack face (with near/far LOD)
js/covers.js              all canvas art: covers, case backs, dividers, signs, chalkboard
js/data.js                RSS + export parsing, TMDB lookups, grouping, stats
js/demo.js                demo library
server.js                 local server + proxy (no dependencies)
api/                      hosted API: _core.js (shared), _vercel.js (Vercel + Blob), one file per route
vercel.json, .vercelignore     Vercel deploy config
worker/worker.js          Cloudflare Worker wrapper (KV for saved stores)
wrangler.toml, .assetsignore   Cloudflare deploy config
vendor/, fonts/           three.js r170, fflate, and the fonts (Japanese fonts subset to the characters used), bundled so it works offline
```

## Contributing
Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to run it locally and the ground rules (no scraping Letterboxd, privacy by default, credit TMDB, keep it free).

## Credits
- Posters and film data: [TMDB](https://www.themoviedb.org/). This product uses the TMDB API but is not endorsed or certified by TMDB. The TMDB logo is shown in the lobby and the pause menu, as their attribution rules require.
- Diaries: each member's public Letterboxd RSS feed, or their own Letterboxd data export.
- Fonts: Anton, Dela Gothic One, Yomogi, DotGothic16, Caveat and Inter (SIL Open Font License). 3D: three.js. Unzipping: fflate.
- Created with ♥ by P4RZ1V4L <sub>(with a lil help of Claude)</sub>

Not affiliated with or endorsed by Letterboxd. Username mode only reads the public RSS feed that every profile publishes.