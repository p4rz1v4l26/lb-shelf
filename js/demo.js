// A made-up member's log so the store can be explored without an account.
const LIST = `Alien|1979;Aliens|1986;The Thing|1982;Blade Runner|1982;Back to the Future|1985;Jaws|1975;The Shining|1980;E.T. the Extra-Terrestrial|1982;Ghostbusters|1984;The Terminator|1984;Terminator 2: Judgment Day|1991;Die Hard|1988;RoboCop|1987;Predator|1987;Total Recall|1990;The Princess Bride|1987;Stand by Me|1986;The Goonies|1985;Big Trouble in Little China|1986;They Live|1988;Escape from New York|1981;Halloween|1978;A Nightmare on Elm Street|1984;Poltergeist|1982;Gremlins|1984;The Fly|1986;Videodrome|1983;Akira|1988;My Neighbor Totoro|1988;Kiki's Delivery Service|1989;Spirited Away|2001;Princess Mononoke|1997;Ghost in the Shell|1995;Perfect Blue|1997;Paprika|2006;Pulp Fiction|1994;Reservoir Dogs|1992;Jackie Brown|1997;Fargo|1996;The Big Lebowski|1998;Raising Arizona|1987;Groundhog Day|1993;Jurassic Park|1993;The Matrix|1999;Fight Club|1999;Se7en|1995;The Silence of the Lambs|1991;Heat|1995;Goodfellas|1990;Casino|1995;Thelma & Louise|1991;Clueless|1995;Scream|1996;Point Break|1991;Speed|1994;Face/Off|1997;Starship Troopers|1997;The Fifth Element|1997;Twelve Monkeys|1995;Gattaca|1997;Chungking Express|1994;In the Mood for Love|2000;Fallen Angels|1995;Hard Boiled|1992;The Killer|1989;Ran|1985;Seven Samurai|1954;Rashomon|1950;Tokyo Story|1953;Vertigo|1958;Rear Window|1954;Psycho|1960;North by Northwest|1959;Some Like It Hot|1959;Singin' in the Rain|1952;Casablanca|1942;Sunset Boulevard|1950;12 Angry Men|1957;Dr. Strangelove|1964;2001: A Space Odyssey|1968;A Clockwork Orange|1971;The Godfather|1972;The Godfather Part II|1974;Chinatown|1974;Taxi Driver|1976;Rocky|1976;Star Wars|1977;Close Encounters of the Third Kind|1977;Apocalypse Now|1979;Mad Max|1979;Mad Max 2|1981;Mad Max: Fury Road|2015;Raiders of the Lost Ark|1981;The Empire Strikes Back|1980;Tron|1982;WarGames|1983;Ferris Bueller's Day Off|1986;The Breakfast Club|1985;Heathers|1988;Beetlejuice|1988;Edward Scissorhands|1990;Batman Returns|1992;Hackers|1995;Office Space|1999;Being John Malkovich|1999;Eternal Sunshine of the Spotless Mind|2004;Lost in Translation|2003;Oldboy|2003;Memories of Murder|2003;The Host|2006;Mother|2009;Parasite|2019;Children of Men|2006;No Country for Old Men|2007;There Will Be Blood|2007;Zodiac|2007;The Social Network|2010;Drive|2011;Under the Skin|2013;Her|2013;Ex Machina|2014;Whiplash|2014;It Follows|2014;The Witch|2015;Arrival|2016;Moonlight|2016;Get Out|2017;Hereditary|2018;Spider-Man: Into the Spider-Verse|2018;Portrait of a Lady on Fire|2019;Uncut Gems|2019;Everything Everywhere All at Once|2022;Aftersun|2022;Past Lives|2023;Oppenheimer|2023;Barbie|2023;Dune: Part Two|2024;Challengers|2024;The Substance|2024;Anora|2024;Nosferatu|2024;Sinners|2025;Weapons|2025;One Battle After Another|2025;Paddington 2|2017;Hot Fuzz|2007;Shaun of the Dead|2004;Snowpiercer|2013;The Raid|2011;John Wick|2014;Prisoners|2013;Gone Girl|2014;Burning|2018;Decision to Leave|2022;Perfect Days|2023;The Zone of Interest|2023;Cats|2019;The Room|2003;Batman & Robin|1997;Highlander II: The Quickening|1991;Battlefield Earth|2000`;

const REVIEWS = [
  'Rewound it twice just to hear that line again.',
  'The kind of movie that makes you want to call someone and say "are you watching this right now?"',
  'I would return this tape late on purpose and happily pay the fee.',
  'Perfect Friday-night movie. Pizza recommended, not required.',
  'Watched at 2am, which is the correct time to watch this.',
  'Some movies have a vibe. This one has a climate.',
  'I get it now. Sorry to everyone I argued with in 2014.',
  'Not for me, but I respect how committed it is.',
  'The score is doing a lot of heavy lifting and I am not complaining.',
  'It sat on my watchlist for six years and I owe it an apology.',
  'Every frame could be a poster. Some of them should be.',
  'Look, it is a bad movie. I had the best time.',
  'Funnier than I remembered, sadder than I remembered.',
  'The tape was a little warped, which honestly added to it.',
  'That ending lives in my head rent free.',
  'Cried at a scene I did not expect to cry at. Classic.',
];

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export function demoData() {
  const r = rng(1987);
  const bad = new Set(['Cats', 'The Room', 'Batman & Robin', 'Highlander II: The Quickening', 'Battlefield Earth']);
  const films = LIST.split(';').map((s, i) => {
    const [title, y] = s.split('|');
    const year = Number(y);
    let rating;
    if (bad.has(title)) rating = [0.5, 1, 1.5, 2][Math.floor(r() * 4)];
    else {
      const x = r();
      rating = x < 0.05 ? null : x < 0.12 ? 2.5 : x < 0.22 ? 3 : x < 0.38 ? 3.5 : x < 0.6 ? 4 : x < 0.8 ? 4.5 : 5;
    }
    const day = Math.floor(r() * 365 * 6.8);
    const d = new Date(Date.UTC(2020, 0, 1) + day * 86400000);
    const review = r() < 0.35 ? REVIEWS[Math.floor(r() * REVIEWS.length)] : '';
    const rewatch = r() < 0.18;
    return {
      id: `${title.toLowerCase()}|${year}`, title, year, rating,
      watchedDate: d.toISOString().slice(0, 10), rewatch, liked: rating >= 4.5 && r() < 0.7,
      review, uri: null, poster: null, tmdbId: null, watchCount: rewatch ? 2 : 1,
    };
  });
    const favs = ['Perfect Days', 'Chungking Express', 'Spirited Away', 'Paddington 2'];
  const favorites = favs.map((t) => films.find((f) => f.title === t)).filter(Boolean).map((f) => { f.rating = 5; f.liked = true; return f.id; });
  return { username: 'p4rz1v4l26', films, favorites, source: 'demo' };
}
