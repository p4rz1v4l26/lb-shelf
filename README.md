# Lb-Shelf 📼

Walk through anyone's Letterboxd like an old neighbourhood Japanese rental shop (レンタルビデオ). Every film they've logged sits face-out on wooden shelves, with TMDB poster art. Pick up a tape and flip it over to see the rating, review and watch date on the back.

**Try it:** [https://lb-shelf.parzival.site/](https://https://lb-shelf.parzival.site/)

## Run it locally

```bash
git clone https://github.com/p4rz1v4l26/lb-shelf.git
cd lb-shelf
node server.js        # → http://localhost:5173
```

You need Node 18 or newer, and there's nothing to install. For posters, paste a free [TMDB API key](https://www.themoviedb.org/settings/api) into the lobby. It's saved to `.env`, which git ignores.

## Three ways in

- **Username:** that member's public RSS feed, about their 50 most recent diary entries. If they've shared their full store on the site, you get everything.
- **Export upload:** your whole history. Get the zip at [letterboxd.com/settings/data](https://letterboxd.com/settings/data/) → Export your data, then drop it in. It's opened in your browser and stays there unless you tick "share".
- **Demo:** a made-up store with about 160 films, so you can look around. Link straight to it with `?demo`.

`?u=username` opens a member's store directly, so links are shareable.

## Controls

- **WASD / arrows** walk · **Shift** run · **Mouse** look
- **Click** a tape to pick it up · **Click / Space** to flip it · move the mouse to turn it
- **E / Right-click** put it back · **T** add it to your Top 4 · **L** open it on Letterboxd
- **/** find a film · **Esc** menu (re-sort shelves by rating, decade, year watched or A–Z)

## In the store

- Wooden shelves, paper lanterns, a noren curtain over the door, and a 受付 counter with a CRT playing… something
- Rental stickers on every tape: 新作 (new), 準新作 (recent) or 旧作 (classic)
- Handwritten POP cards (店長のおすすめ!) under five-star favourites
- A **Top 4 wall** (マイベスト4) with an info card for each film, and a **Just returned** shelf of your latest watches
- A corkboard お知らせ notice with your store stats

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how the code is laid out and the ground rules (no scraping Letterboxd, privacy by default, credit TMDB, keep it free).

## Credits

- Posters and film data: [TMDB](https://www.themoviedb.org/). This product uses the TMDB API but is not endorsed or certified by TMDB.
- Diaries: each member's public Letterboxd RSS feed, or their own Letterboxd data export.
- Fonts: Anton, Dela Gothic One, Yomogi, DotGothic16, Caveat and Inter (SIL Open Font License). 3D: three.js. Unzipping: fflate.
- Created with ♥ by P4RZ1V4L <sub>(with a lil help of Claude)</sub>

Not affiliated with or endorsed by Letterboxd. [MIT License](LICENSE).
