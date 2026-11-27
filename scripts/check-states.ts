// Step 2c check: filmState on hand-made cases, then a count on the real data.
//
// Run:  npm run check-states

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { filmState, latestPerMember, type FilmState } from "../app/states";
import type { WatchEntry } from "./rss";
import type { GraphData } from "./enrich";

// A tiny entry builder so each case reads as one line.
const e = (member: string, rating: number | null, liked = false, watchedDate = "2026-01-01"): WatchEntry => ({
  member, rating, liked, watchedDate, tmdbId: 1, title: "X", year: 2000, source: "rss",
});

// 1. Each state, plus the precedence and edge cases.
assert.equal(filmState(e("me", 4, true), [e("a", 2, true)]), "synced"); // both hearted
assert.equal(filmState(e("me", null, true), [e("a", null, true)]), "synced"); // hearts, no stars
assert.equal(filmState(null, [e("a", 4.5), e("b", 4)]), "hotMatch");
assert.equal(filmState(e("me", 3, true), [e("a", 1), e("b", 2)]), "guiltyPleasure");
assert.equal(filmState(null, [e("a", 1), e("b", 2)]), "landmine");
assert.equal(filmState(null, [e("a", 4.5), e("b", 1.5)]), "unexplored"); // avg 3.0: mixed
assert.equal(filmState(null, [e("a", null)]), "unexplored"); // watched, no stars
assert.equal(filmState(e("me", 5), [e("a", 1)]), null); // I watched, no heart
assert.equal(filmState(e("me", 4, true), []), null); // only I watched it
assert.equal(filmState(e("me", 2, true), [e("a", 1, true)]), "synced"); // synced beats guilty pleasure

// Rewatch: only the newest entry per member counts.
const [latest] = latestPerMember([e("a", 1, false, "2025-01-01"), e("a", 5, false, "2026-01-01")]);
assert.equal(latest.rating, 5);
console.log("All filmState cases pass.");

// 2. How the states fall on the real data.
const data: GraphData = JSON.parse(await readFile("data/graph-data.json", "utf8"));
const [me] = data.members;
const counts = new Map<FilmState | null, number>();
for (const id of Object.keys(data.films)) {
  const entries = latestPerMember(data.entries.filter((x) => String(x.tmdbId) === id));
  const state = filmState(entries.find((x) => x.member === me) ?? null, entries.filter((x) => x.member !== me));
  counts.set(state, (counts.get(state) ?? 0) + 1);
}
console.log(`\nReal data (${me} as "me"):`);
for (const [state, n] of counts) console.log(`  ${(state ?? "none (grey)").padEnd(16)} ${n}`);
