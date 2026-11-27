// Step 1b: turn a Letterboxd RSS feed into a list of WatchEntry objects.
//
// This file only exports things; it does nothing when run on its own.
// Other scripts import parseRssFeed from here.

import { XMLParser } from "fast-xml-parser";

// The one shape every data source (rss, csv, api) must produce.
// The rest of the app only ever sees this, never raw feed items.
export type WatchEntry = {
  member: string; // Letterboxd username
  tmdbId: number | null; // null until matched
  title: string;
  year: number | null;
  rating: number | null; // 0.5–5.0, null if logged without a rating
  liked: boolean;
  watchedDate: string | null; // ISO date, e.g. "2026-11-10"
  source: "rss" | "csv" | "api";
};

// parseTagValue: false keeps every value as text. Otherwise the parser would
// turn a film called "1917" or "300" into a number. We convert the fields
// that really are numbers ourselves, with toNumber below.
const parser = new XMLParser({
  parseTagValue: false,
  isArray: (tagName) => tagName === "item",
});

// Text -> number, or null when the tag is missing, empty or not a number.
// (Number("") is 0, which is why the empty case is checked first.)
function toNumber(value: unknown): number | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const n = Number(value);
  return Number.isNaN(n) ? null : n;
}

export function parseRssFeed(xml: string, member: string): WatchEntry[] {
  const items: Record<string, unknown>[] = parser.parse(xml)?.rss?.channel?.item ?? [];

  return items
    // Lists ("Top 10 2024") are feed items too, but have no film fields. Skip them.
    .filter((item) => typeof item["letterboxd:filmTitle"] === "string")
    .map((item) => ({
      member,
      tmdbId: toNumber(item["tmdb:movieId"]),
      title: item["letterboxd:filmTitle"] as string,
      year: toNumber(item["letterboxd:filmYear"]),
      rating: toNumber(item["letterboxd:memberRating"]),
      liked: item["letterboxd:memberLike"] === "Yes",
      watchedDate: (item["letterboxd:watchedDate"] as string | undefined) || null,
      source: "rss" as const,
    }));
}
