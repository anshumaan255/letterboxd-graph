// Step 1d: look up one film on TMDB, with a cache on disk.
//
// Film details rarely change, so each film is fetched once and saved to
// data/tmdb/<id>.json. Later runs read that file and make no request.

import { mkdir, readFile, writeFile } from "node:fs/promises";

// Only the parts of TMDB's answer the graph needs.
export type Film = {
  tmdbId: number;
  title: string;
  year: number | null;
  genres: string[]; // e.g. ["Horror", "Action"]
  keywords: string[]; // e.g. ["zombie", "based on video game"]
  posterPath: string | null; // e.g. "/abc123.jpg", added to TMDB's image URL later
};

const CACHE_DIR = "data/tmdb";

// Returns the film, plus whether it came from the cache.
// film is null when TMDB has no movie with this id.
export async function getFilm(tmdbId: number): Promise<{ film: Film | null; cached: boolean }> {
  const cachePath = `${CACHE_DIR}/${tmdbId}.json`;

  // 1. Cache first. readFile throws if the file is not there; then we fetch.
  try {
    return { film: JSON.parse(await readFile(cachePath, "utf8")), cached: true };
  } catch {
    // not cached yet
  }

  // 2. The key comes from .env.local and never appears in the code.
  const key = process.env.TMDB_API_KEY;
  if (!key) throw new Error("TMDB_API_KEY is not set. Check .env.local.");

  // append_to_response=keywords gets details and keywords in one request.
  // api.tmdb.org is TMDB's second official address. The usual one,
  // api.themoviedb.org, is blocked by some Indian internet providers (Jio).
  const url = new URL(`https://api.tmdb.org/3/movie/${tmdbId}`);
  url.searchParams.set("append_to_response", "keywords");

  // TMDB gives out two kinds of credential. The long "API Read Access Token"
  // (starts with "eyJ") goes in a header; the short "API Key" goes in the URL.
  const headers: Record<string, string> = {};
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  else url.searchParams.set("api_key", key);

  const response = await fetch(url, { headers });

  if (response.status === 404) return { film: null, cached: false };
  if (response.status === 401) throw new Error("TMDB rejected the API key (401). Check .env.local.");
  if (!response.ok) throw new Error(`TMDB returned HTTP ${response.status} for film ${tmdbId}`);

  // 3. Keep only what we need. TMDB uses snake_case and nests the keywords.
  const data = await response.json();
  const film: Film = {
    tmdbId,
    title: data.title,
    year: data.release_date ? Number(data.release_date.slice(0, 4)) : null,
    genres: (data.genres ?? []).map((g: { name: string }) => g.name),
    keywords: (data.keywords?.keywords ?? []).map((k: { name: string }) => k.name),
    posterPath: data.poster_path ?? null,
  };

  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(cachePath, JSON.stringify(film, null, 2), "utf8");
  return { film, cached: false };
}
