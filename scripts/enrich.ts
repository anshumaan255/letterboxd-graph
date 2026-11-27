// Steps 1d and 1e: get TMDB details for every film in the saved feeds,
// then write everything to one file, data/graph-data.json.
//
// Run:  npm run enrich -- <your-username> <username> ...
//
// Reads data/<username>-rss.xml (saved by fetch-feeds), so it makes no
// request to Letterboxd. Only TMDB is contacted, and only for films that
// are not in the cache yet.

import { readFile, writeFile } from "node:fs/promises";
import { parseRssFeed, type WatchEntry } from "./rss";
import { getFilm, type Film } from "./tmdb";

// The shape of data/graph-data.json. The graph UI in step 2 loads this.
export type GraphData = {
  members: string[]; // the first one is "me"
  entries: WatchEntry[];
  films: Record<string, Film>; // TMDB id -> film, so a shared film is stored once
};

const usernames = process.argv.slice(2);
if (usernames.length === 0) {
  console.error("Usage: npm run enrich -- <username> <username> ...");
  process.exit(1);
}

// 1. Collect the entries and TMDB ids from every member's saved feed.
//    A Set keeps each id once, even if several members logged the film.
const allEntries: WatchEntry[] = [];
const ids = new Set<number>();
for (const username of usernames) {
  let xml: string;
  try {
    xml = await readFile(`data/${username}-rss.xml`, "utf8");
  } catch {
    console.error(`No saved feed for ${username}. Run fetch-feeds for them first.`);
    process.exit(1);
  }
  for (const entry of parseRssFeed(xml, username)) {
    allEntries.push(entry);
    if (entry.tmdbId !== null) ids.add(entry.tmdbId);
  }
}
console.log(`${ids.size} different films to look up`);

// 2. One film at a time, so TMDB never gets a burst of requests.
const films: Film[] = [];
let fromCache = 0;
const notFound: number[] = [];

for (const id of ids) {
  const { film, cached } = await getFilm(id);
  if (film === null) {
    notFound.push(id);
    continue;
  }
  films.push(film);
  if (cached) fromCache++;
}

console.log(`  from cache:        ${fromCache}`);
console.log(`  fetched from TMDB: ${films.length - fromCache}`);
console.log(`  not found on TMDB: ${notFound.length} ${notFound.join(", ")}`);

// 3. Count how often each genre and keyword appears, most common first.
function countNames(lists: string[][]): [string, number][] {
  const counts = new Map<string, number>();
  for (const name of lists.flat()) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

const genres = countNames(films.map((f) => f.genres));
const keywords = countNames(films.map((f) => f.keywords));

console.log(`\nGenres (${genres.length}):`);
for (const [name, count] of genres) console.log(`  ${name.padEnd(20)} ${count}`);

console.log(`\nKeywords: ${keywords.length} different ones. Top 15:`);
for (const [name, count] of keywords.slice(0, 15)) console.log(`  ${name.padEnd(30)} ${count}`);

// 4. Write the combined file (step 1e).
//    Keep only entries whose film TMDB knows. That drops TV items and
//    anything with no TMDB movie id, which the graph cannot place.
const filmsById: Record<string, Film> = {};
for (const film of films) filmsById[film.tmdbId] = film;

const entries = allEntries.filter((e) => e.tmdbId !== null && e.tmdbId in filmsById);

const graphData: GraphData = { members: usernames, entries, films: filmsById };
await writeFile("data/graph-data.json", JSON.stringify(graphData, null, 2), "utf8");

console.log(
  `\nWrote data/graph-data.json: ${usernames.length} members, ${entries.length} entries` +
    ` (${allEntries.length - entries.length} dropped), ${films.length} films`,
);
