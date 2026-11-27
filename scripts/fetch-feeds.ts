// Step 1c: fetch several members' feeds, one after another.
//
// Run:  npm run fetch-feeds -- <username> <username> ...
//
// For each member: fetch the feed, save the raw XML to data/, and turn it
// into WatchEntry objects with parseRssFeed from step 1b.

import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { parseRssFeed, type WatchEntry } from "./rss";

const DELAY_MS = 2000; // pause between requests, to be gentle on Letterboxd

// 1. Everything after the script name is a username.
const usernames = process.argv.slice(2);
if (usernames.length === 0) {
  console.error("Usage: npm run fetch-feeds -- <username> <username> ...");
  process.exit(1);
}

// A username ends up in a URL and a file name, so only allow safe characters.
for (const username of usernames) {
  if (!/^[A-Za-z0-9_]+$/.test(username)) {
    console.error(`"${username}" does not look like a Letterboxd username.`);
    process.exit(1);
  }
}

await mkdir("data", { recursive: true });

// 2. One member at a time. "await" inside a for loop means each request
//    finishes before the next one starts: no parallel bursts.
const allEntries: WatchEntry[] = [];

for (const [index, username] of usernames.entries()) {
  if (index > 0) await sleep(DELAY_MS); // no need to wait before the first one

  const response = await fetch(`https://letterboxd.com/${username}/rss/`, {
    headers: { "User-Agent": "letterboxd-graph (personal learning project)" },
  });

  // A bad username (404) or a block (403) should not stop the other members.
  if (!response.ok) {
    console.log(`${username}: HTTP ${response.status}, skipped`);
    continue;
  }

  const xml = await response.text();
  await writeFile(`data/${username}-rss.xml`, xml, "utf8");

  const entries = parseRssFeed(xml, username);
  allEntries.push(...entries);

  // The oldest watched date shows how far back this member's feed reaches.
  const dates = entries.flatMap((e) => (e.watchedDate ? [e.watchedDate] : [])).sort();
  console.log(
    `${username}: ${entries.length} entries` +
      `, ${entries.filter((e) => e.rating === null).length} without a rating` +
      `, ${entries.filter((e) => e.tmdbId === null).length} without a TMDB id` +
      `, oldest ${dates[0] ?? "n/a"}`,
  );
}

// 3. Totals. Films seen by more than one member are what the graph is built on.
const membersPerFilm = new Map<number, Set<string>>();
for (const entry of allEntries) {
  if (entry.tmdbId === null) continue;
  if (!membersPerFilm.has(entry.tmdbId)) membersPerFilm.set(entry.tmdbId, new Set());
  membersPerFilm.get(entry.tmdbId)!.add(entry.member);
}
const shared = [...membersPerFilm.values()].filter((members) => members.size > 1).length;

console.log(`\nTotal: ${allEntries.length} entries, ${membersPerFilm.size} different films`);
console.log(`Films logged by more than one member: ${shared}`);
