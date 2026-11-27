// Step 2c: decide which colour state a film is in.
//
// A pure function: data in, state out, no side effects. That makes it easy
// to check with plain asserts (scripts/check-states.ts) and to tune later.
// Rules agreed in CLAUDE.md section 7; explained in docs/kb.md.

import type { WatchEntry } from "../scripts/rss";

export type FilmState = "synced" | "hotMatch" | "guiltyPleasure" | "landmine" | "unexplored";

export const STATE_COLOURS: Record<FilmState, string> = {
  synced: "#00E054",
  hotMatch: "#FF8000",
  guiltyPleasure: "#A855F7",
  landmine: "#E11D48",
  unexplored: "#40BCF4",
};

// Display names, in precedence order (the panel lists films in this order).
export const STATE_LABELS: Record<FilmState, string> = {
  synced: "Synced",
  hotMatch: "Hot Match",
  guiltyPleasure: "Guilty Pleasure",
  landmine: "Landmine",
  unexplored: "Unexplored",
};

// Friends' star average at or above HIGH = loved; at or below LOW = disliked.
export const HIGH = 3.5;
export const LOW = 2.0;

// Keep each member's most recent entry, so a rewatch doesn't count twice.
// "YYYY-MM-DD" strings sort correctly as plain text.
export function latestPerMember(entries: WatchEntry[]): WatchEntry[] {
  const latest = new Map<string, WatchEntry>();
  for (const e of entries) {
    const prev = latest.get(e.member);
    if (!prev || (e.watchedDate ?? "") > (prev.watchedDate ?? "")) latest.set(e.member, e);
  }
  return [...latest.values()];
}

// mine: my latest entry for the film, or null if I haven't logged it.
// friends: each friend's latest entry for the film.
// Returns null when no state applies (drawn grey).
export function filmState(mine: WatchEntry | null, friends: WatchEntry[]): FilmState | null {
  // Average over ALL friends who gave stars. Unrated entries are left out.
  const ratings = friends.flatMap((f) => (f.rating === null ? [] : [f.rating]));
  const avg = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null;

  // Checked in precedence order; the first match wins.
  // "Liked" means the heart (e.liked), not a star threshold.
  if (mine?.liked && friends.some((f) => f.liked)) return "synced";
  if (!mine && avg !== null && avg >= HIGH) return "hotMatch";
  if (mine?.liked && avg !== null && avg <= LOW) return "guiltyPleasure";
  if (!mine && avg !== null && avg <= LOW) return "landmine";
  if (!mine && friends.length > 0) return "unexplored";
  return null;
}
