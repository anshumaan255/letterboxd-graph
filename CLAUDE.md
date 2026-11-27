# Letterboxd Social Graph & Genre Heat Map

A web app where a Letterboxd member enters their username and sees an interactive force-directed graph of films clustered by genre, built from their own diary and their friends' diaries. It highlights unseen films friends rated highly, shared favourites, and low-rated "landmines".

The original spec is in `Letterboxd Social Graph Architecture.md` (copy it into this folder if it is not here yet). **Where this file and the spec disagree, this file wins.** It records decisions made after the spec was reviewed.

## How to work with me

- This is a learning project. I want to understand the code, not just receive it.
- I have a front-end background but I'm still building confidence in JavaScript/TypeScript and Node.
- Work one step at a time. Explain what a step does and why before writing it, keep changes small, and stop for me to run and check things before moving on.
- Don't scaffold several phases at once, and don't add libraries without saying why.
- `docs/kb.md` is the learning knowledge base (concepts, data findings, gotchas). Update it at the end of each step.

## Goal and constraints

- Target: a small, non-commercial, friends-only deployment (well under 100 users). Not a public launch.
- Be gentle with Letterboxd: low request volume, heavy caching, no parallel bursts against their site.
- Letterboxd API beta access has been applied for (email to api@letterboxd.com). **Not confirmed. Do not assume it exists.**

## Changes to the original spec

### 1. "Unseen" cannot come from RSS alone
Letterboxd RSS feeds return only about the last 50 activity items. A film I watched two years ago would wrongly show as unseen. Full watch history has to come from the Letterboxd CSV export (or the official API if access is granted). RSS is only good for recent activity and "momentum".

### 2. Data sources sit behind one interface
Build ingestion as swappable sources that all return the same normalised shape:

- `rss` – recent diary entries (works locally; may be blocked from cloud hosts)
- `csv` – user-uploaded Letterboxd export (full history; the reliable path for deployment)
- `api` – official Letterboxd API (only if access is granted)

The graph, scoring and UI code must never know which source the data came from.

Suggested normalised entry:

```ts
type WatchEntry = {
  member: string;          // Letterboxd username
  tmdbId: number | null;   // null until matched
  title: string;
  year: number | null;
  rating: number | null;   // 0.5–5.0, null if logged without a rating
  liked: boolean;
  watchedDate: string | null; // ISO date
  source: "rss" | "csv" | "api";
};
```

### 3. No Playwright in the hosted app
The spec uses Playwright to read following/followers lists. Drop it from the deployed version: it is heavy on serverless hosting and the pages are server-rendered HTML anyway. Friends are entered manually first. Auto-detecting mutuals is the last, optional step.

### 4. Drop the 2–3 second load target
A cold load will realistically take several seconds. Stream results progressively so it feels fast; don't design around a hard number.

### 5. TMDB usage
- Use `/movie/{id}?append_to_response=keywords` so each film is one request, not two.
- Cache film metadata long-term (it rarely changes). Only member feeds need a short TTL (about 6 hours).
- The API key stays server-side in `.env.local` and is never committed or sent to the browser.
- Show TMDB attribution in the UI.
- CSV exports have no TMDB IDs, so those films are matched by title + year via TMDB search. Handle remakes, foreign titles and no-match cases explicitly.

### 6. Cap the hubs
TMDB keywords are noisy and number in the thousands. Use the official genres plus only the top 10–15 keywords by frequency in the current data. Otherwise the graph becomes a hairball, since most films already link to 2–3 genres.

### 7. Colour state precedence
A film can match more than one state (one friend rates it 4.5, another 1.5). Decide the state with a fixed precedence order in one pure function, and define behaviour for:
- entries logged with no rating
- TV entries or items with no TMDB movie ID (skip them)
- what "liked" means for the Synced state (rating threshold vs. heart)

**Confirmed (2026-11-26):** Synced > Hot Match > Guilty Pleasure > Landmine > Unexplored. **"Liked" means the heart only**, not a star threshold (a heart is simple enjoyment, separate from the star scale). Implemented in `app/states.ts`:
- Synced: I hearted it and at least one friend hearted it.
- Hot Match: I haven't logged it; friends' star average (over all friends who rated it) ≥ 3.5.
- Guilty Pleasure: I hearted it; friends' star average ≤ 2.0. *(My rule, not yet confirmed against the spec.)*
- Landmine: I haven't logged it; friends' star average ≤ 2.0.
- Unexplored: I haven't logged it; a friend has, with no strong signal.
- Otherwise no state (grey), e.g. I watched without a heart, or only I watched it. *(Default, not yet confirmed.)*
- Unrated entries count as watched but are left out of averages. Each member's latest entry counts (rewatches don't double up).

### 8. Fix the heat score
The spec's formula averages only friends who rated a film 3.5 or higher, so a film three friends hated and one loved scores as if everyone loved it. Changes wanted:
- average over **all** friends who rated the film, not just the positive ones
- diminishing returns on the friend-count bonus instead of a straight line
- graded momentum (how many of my last N entries are in the genre) instead of a 1.5 / 1.0 switch
- recency decay on friends' watches

Keep the scoring in pure functions with unit tests so it is easy to tune.

### 9. Deployment notes
- Letterboxd sits behind Cloudflare. Requests from cloud hosting IPs may be challenged or blocked even when they work from my laptop. Test this early with a friends-only deploy.
- Use hosted Redis or Postgres for caching. SQLite does not persist on serverless hosting (fine for local development).
- Serverless functions have execution time limits that can cut off long SSE streams.
- Rate-limit our own API route so the site can't be used to hammer Letterboxd or burn the TMDB quota.

### 10. Cut from the first version
- Vibe Mixer (Shift+Click multi-hub intersection)
- Streaming availability in the side drawer
- Auto-follow crawler

## Build order

1. **Data script.** A plain Node/TypeScript script: my username plus 2–3 friends' usernames typed by hand, fetch RSS, enrich with TMDB, write one JSON file. This tests the riskiest assumptions first. Verify what the RSS feed really contains (item count, rating, like, watched date, TMDB ID fields) rather than trusting the spec.
2. **Graph UI on that JSON.** Next.js + `react-force-graph-2d` (client-only dynamic import, `ssr: false`). Colour states, hover spotlight, rating slider, side drawer. Use the real JSON from step 1, not invented mock data.
3. **Scoring engine.** Set-diffing, state assignment and heat score as pure functions with unit tests.
4. **CSV upload source.** Parse the Letterboxd export, match to TMDB, feed the same pipeline. This fixes "unseen" and is the deployable path.
5. **Live pipeline.** API route, caching, then SSE streaming. When adding nodes to the graph incrementally, keep existing node objects stable so the layout doesn't jump.
6. **Friends-only deploy.** Check whether RSS fetching survives on the host.
7. **Optional:** auto-detect mutuals; swap in the official API if access is granted.

## Tech stack

- Next.js (React, TypeScript), Tailwind CSS, shadcn/ui
- `react-force-graph-2d` (canvas + d3-force)
- `fast-xml-parser` for RSS
- TMDB API for genres, keywords and posters
- Local dev cache: SQLite or a JSON file. Hosted: Redis or Postgres.

## Visual reference

Dark canvas `#14181c`. Node colours: Hot Match `#FF8000`, Synced `#00E054`, Unexplored `#40BCF4`, Landmine `#E11D48`, Guilty Pleasure `#A855F7`. Full trigger conditions are in the spec, subject to the precedence rules in section 7.

## Current status

- Spec reviewed; decisions above agreed.
- API access email sent; **no reply as of 2026-11-27. Proceeding without the API** (RSS + CSV cover everything up to step 7; at most one short follow-up email).
- Build order item 1 (data script) is in progress, split into small parts:
  - **1a. Inspect RSS: done (2026-11-16).** `scripts/inspect-rss.ts`, run against `anshumaan255` from the laptop: HTTP 200, no Cloudflare block. Findings:
    - 53 items: 39 `letterboxd-watch-*` and 11 `letterboxd-review-*` (both are diary entries with film fields), plus 3 `letterboxd-list-*` (lists with no film fields; skip them).
    - Film items carry `letterboxd:filmTitle`, `letterboxd:filmYear` (number), `letterboxd:watchedDate` ("YYYY-MM-DD"), `letterboxd:memberRating` (number, e.g. 4 or 3.5), `letterboxd:memberLike` and `letterboxd:rewatch` ("Yes"/"No" strings), and `tmdb:movieId` (number). The TMDB ID comes straight from the feed, so RSS entries need no title search.
    - The 50 entries cover about 16 months (2025-07-27 to 2026-11-10).
    - Not yet seen: an entry with no rating (all 50 were rated), and whether TV items show up as `tmdb:tvId`. 1b must treat a missing rating as `null`.
  - **1b. Normalise: done (2026-11-16).** `scripts/rss.ts` exports the `WatchEntry` type and `parseRssFeed(xml, member)`. The parser keeps all values as text (`parseTagValue: false`) so titles like "1917" stay strings; year, rating and TMDB ID are converted explicitly. Entries with no `tmdb:movieId` are kept with `tmdbId: null` for now. `npm run check-normalise -- <username>` tests it against the saved XML: 50 entries for `anshumaan255`, as expected.
  - **1c. Fetch several feeds: done (2026-11-16).** `scripts/fetch-feeds.ts`, run as `npm run fetch-feeds -- <username> <username> ...`. Fetches one member at a time with a 2 second pause, saves each raw feed to `data/`, and skips a member on a non-200 status. First run: two members gave 50 entries each (100 entries, 92 different films); a third username returned 404 and was skipped. Feed depth varies a lot by member: 50 entries covered 16 months for one and 7 months for the other. Still not seen: an unrated entry or a TV item.
  - **1d. TMDB enrichment: done (2026-11-16).** `scripts/tmdb.ts` exports the `Film` type and `getFilm(tmdbId)`, which caches each film in `data/tmdb/<id>.json`. `npm run enrich -- <username> ...` reads the saved feeds and looks up every film. Findings from 92 films:
    - **Use `api.tmdb.org`, not `api.themoviedb.org`.** My ISP (Jio) blocks the main domain; the alternate official host works.
    - All 92 films found. 16 genres, about 2.6 genres per film. Drama (42) and Comedy (41) dominate.
    - 910 different keywords; the most common appears on only 12 films. The top 15 includes mood tags ("amused", "adoring", "approving") and "aftercreditsstinger", so the keyword hubs in section 6 need a small blocklist, not just top-N by frequency.
  - **1e. Combined JSON: done (2026-11-16).** `npm run enrich -- <my-username> <username> ...` now also writes `data/graph-data.json` (`GraphData` type in `scripts/enrich.ts`): `members` (first one is me), `entries` (`WatchEntry[]`), and `films` keyed by TMDB ID. Entries with no TMDB film are dropped. Current file: 2 members, 100 entries, 92 films.
- **Build order item 1 is complete.**
- Build order item 2 (graph UI) is in progress:
  - **2a. Next.js setup: done (2026-11-26).** Added `next`, `react`, `react-dom` by hand (not `create-next-app`, the folder wasn't empty). Next.js 16. `npm run dev` serves http://localhost:3000. Added `app` to tsconfig `include`.
  - **2b. Force graph: done (2026-11-26).** `app/page.tsx` (Server Component) builds film nodes, genre hub nodes and film→genre links; `app/Graph.tsx` (Client Component) draws them with `react-force-graph-2d` via `dynamic(..., { ssr: false })`. Renders with no console errors. Drama/Comedy hubs crowd the centre and some labels overlap; the initial view is zoomed out.
  - **2c. Colour states: done (2026-11-26).** `app/states.ts` (`filmState`, `latestPerMember`, `STATE_COLOURS`); `npm run check-states` runs asserts and counts states on real data: 28 Hot Match, 13 Unexplored, 1 Landmine, 50 grey, 0 Synced. Why so grey: I hearted only 3 of 50 entries (my friend: 45), and only 8 films are logged by both of us.
  - **2d. Spotlight and layout: done (2026-11-26).** In `app/Graph.tsx`: hovering a node keeps it and its neighbours bright and fades the rest; `graphData` is memoised so re-renders don't restart the layout; hubs repel harder (charge -400 vs -20 for films, `distanceMax(200)` so lightly linked hubs like Documentary aren't flung off-screen; link distance 40); zoom to fit once after the first layout. Forces are set on the first engine tick because the library's types only accept a ref object, not a callback ref.
  - **2d+. Pin a genre: done (2026-11-26).** Click a genre to pin its spotlight (stays after hover-off); film tooltip shows title, year and genres. Hovering any node (or a panel row) spotlights it, so hovering a film lights up its genres; moving off returns to the pin. The hovered panel row also lists the film's genres. Click the genre again, empty space, or × to unpin. Titles drawn on the canvas were too cluttered, so the pinned genre's films are listed in a right-hand panel instead (grouped by state in precedence order, then A–Z); hovering a row rings that film's dot. This panel is the seed of the side drawer.
  - **Next: 2e**, rating slider, then the side drawer.
