# Contributing to Lb-Shelf 📼

Thanks for wanting to help stock the shelves! Lb-Shelf is a small, free fan project, so contributions of any size are welcome: bug reports, ideas, fixes, new store details, or translations of the Japanese signage.

## Ways to help
- **Report a bug or suggest an idea:** [open an issue](https://github.com/p4rz1v4l26/lb-shelf/issues). For bugs, say what you did, what you expected, your browser, and whether you used a username or an export upload.
- **Fix something or add a feature:** fork the repo, make your change on a branch, and open a pull request.
- **Small polish counts too:** typos, better wording, accessibility and performance tweaks are all appreciated.

## Running it locally
You need Node 18 or newer. There's nothing to install.

```bash
git clone https://github.com/p4rz1v4l26/lb-shelf.git
cd lb-shelf
node server.js        # → http://localhost:5173
```

- Click **Walk the demo store** to try things without an account.
- For posters, paste a free [TMDB API key](https://www.themoviedb.org/settings/api) into the lobby. It's saved to `.env`, which git ignores. Never commit a key.
- Username search and sharing go through `server.js` locally. The hosted versions use `api/` (Vercel) and `worker/` (Cloudflare).

## Where things live
| File | What it does |
|---|---|
| `js/main.js` | renderer, controls, picking up and flipping tapes, search, minimap |
| `js/store.js` | store layout, racks, shelf texture atlases, Top 4 wall, signs and lanterns |
| `js/covers.js` | all the canvas art: covers, case backs, dividers, signs |
| `js/data.js` | RSS and export parsing, saved stores, grouping, stats |
| `js/posters.js` | fetching TMDB posters, with retries |
| `api/_core.js` | the hosted API shared by Vercel and Cloudflare |
| `server.js` | local server and proxy |

No build step: it's plain ES modules, with three.js and fflate bundled in `vendor/`. Please keep it that way, so anyone can clone it and run `node server.js`.

## Ground rules
These keep the project safe for everyone who uses it, so pull requests that break them can't be merged:

1. **No scraping Letterboxd.** Data comes only from each member's public RSS feed or their own data export. Letterboxd's terms forbid scraping, and it would put the site and people's accounts at risk. That includes third-party scraping APIs.
2. **Privacy by default.** Uploaded exports stay in the visitor's browser unless they tick "share". Don't send personal data anywhere new, and never read or store the email in `profile.csv`.
3. **Credit TMDB.** Posters come only from TMDB, and the TMDB logo and notice stay visible.
4. **Keep it free.** Lb-Shelf is non-commercial: no ads, no paywalls, no tracking.
5. **Keep the vibe.** A warm, slightly worn Japanese rental shop. New UI should fit the paper, wood and ink look (see the colour variables in `style.css`).

## Before you open a pull request
- Run `node server.js`, open the demo store and walk around: pick up a tape, flip it, put it back, search with `/`, and change the shelf order in the Esc menu.
- If you touched uploads, try a real Letterboxd export (or the CSVs from one).
- Check the browser console for errors.
- Keep pull requests focused on one change, and describe what you changed and why. Screenshots or a short clip are great for anything visual.
- If you add Japanese text to the canvas art, regenerate the font subsets in `fonts/` so the new characters render.

## Code of conduct
Be kind, be patient, and assume good intent, like a good video store clerk. Harassment of any kind isn't welcome.

By contributing, you agree that your contributions are licensed under the project's [MIT License](LICENSE).
