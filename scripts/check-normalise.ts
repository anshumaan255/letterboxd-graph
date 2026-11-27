// Step 1b check: run parseRssFeed and look at the result.
//
// Run:  npm run check-normalise -- <letterboxd-username>
//
// It reads data/<username>-rss.xml, the file inspect-rss saved,
// so it makes no request to Letterboxd.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseRssFeed } from "./rss";

// 1. A tiny hand-written feed with the awkward cases the real feed did not have:
//    a title that looks like a number, an entry with no rating, and a list.
const tricky = `<rss><channel>
  <item>
    <letterboxd:filmTitle>1917</letterboxd:filmTitle>
    <letterboxd:filmYear>2019</letterboxd:filmYear>
    <letterboxd:watchedDate>2026-01-02</letterboxd:watchedDate>
    <letterboxd:memberLike>Yes</letterboxd:memberLike>
    <tmdb:movieId>530915</tmdb:movieId>
  </item>
  <item><title>Top 10 2024</title></item>
</channel></rss>`;

assert.deepEqual(parseRssFeed(tricky, "someone"), [
  {
    member: "someone",
    tmdbId: 530915,
    title: "1917", // still text, not the number 1917
    year: 2019,
    rating: null, // no rating tag -> null, not 0
    liked: true,
    watchedDate: "2026-01-02",
    source: "rss",
  },
]);
console.log("Tricky cases: OK");

// 2. The real feed saved by inspect-rss.
const username = process.argv[2];
if (!username) {
  console.error("Usage: npm run check-normalise -- <letterboxd-username>");
  process.exit(1);
}

const xml = await readFile(`data/${username}-rss.xml`, "utf8");
const entries = parseRssFeed(xml, username);

console.log(`\n${entries.length} entries for ${username}`);
console.log(`  without a rating:  ${entries.filter((e) => e.rating === null).length}`);
console.log(`  without a TMDB id: ${entries.filter((e) => e.tmdbId === null).length}`);
console.log(`  liked:             ${entries.filter((e) => e.liked).length}`);

console.log("\nFirst 3 entries:");
console.log(JSON.stringify(entries.slice(0, 3), null, 2));
