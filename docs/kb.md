# Letterboxd Graph: Knowledge Base

A learning guide to this project: what each part does, why it was built that way, and the JavaScript/TypeScript/Node/React ideas it uses along the way. Each section points to the real code.

- **Decisions and build order** live in [`CLAUDE.md`](../CLAUDE.md). This file explains; that one decides.
- **Last updated:** 2026-11-26, after step 2d.

---

## 1. The project in one paragraph

You type your Letterboxd username (plus a few friends'). The app collects everyone's diary entries, looks up each film on TMDB to get its genres, and draws a force-directed graph: films are small dots, genres are big hubs, and each film is linked to its genres. Colours (coming in step 2c) will show which films friends loved that you haven't seen, which ones you all agree on, and which ones to avoid.

---

## 2. How to run things

| Command | What it does | Talks to the internet? |
|---|---|---|
| `npm run inspect-rss -- <user>` | Fetches one feed, prints what fields it has, saves the raw XML | Letterboxd |
| `npm run check-normalise -- <user>` | Runs the parser on the saved XML and checks tricky cases | No |
| `npm run fetch-feeds -- <user> <user> ...` | Fetches several feeds, one at a time with a 2 s pause, saves each to `data/` | Letterboxd |
| `npm run enrich -- <me> <friend> ...` | Looks up every film on TMDB (cached), writes `data/graph-data.json` | TMDB (only uncached films) |
| `npm run check-states` | Asserts on film-state cases, then counts states in the real data | No |
| `npm run dev` | Starts the web app at http://localhost:3000 | No (reads the JSON file) |

The `--` in `npm run x -- a b` means "everything after this goes to the script, not to npm".

To refresh the graph with new data: `fetch-feeds`, then `enrich`, then reload the page.

---

## 3. How data flows

```
 Letterboxd RSS ──fetch-feeds──▶ data/<user>-rss.xml
                                        │
                                  parseRssFeed (rss.ts)
                                        ▼
                                  WatchEntry[]  ◀── the one shape every source produces
                                        │
             TMDB API ◀──getFilm (tmdb.ts)── enrich.ts ──▶ data/tmdb/<id>.json  (cache)
                                        ▼
                              data/graph-data.json   { members, entries, films }
                                        │
                           app/page.tsx  (server: builds nodes + links)
                                        ▼
                           app/Graph.tsx (browser: draws the canvas)
```

Later, a CSV upload source (step 4) will produce the same `WatchEntry[]` and plug in at the same point. Nothing below that line will need to change.

---

## 4. File map

| File | Role |
|---|---|
| `scripts/inspect-rss.ts` | 1a. One-off exploration of a real feed |
| `scripts/rss.ts` | 1b. `WatchEntry` type and `parseRssFeed(xml, member)` |
| `scripts/check-normalise.ts` | 1b. Self-check for the parser, using `node:assert` |
| `scripts/fetch-feeds.ts` | 1c. Polite multi-member fetcher |
| `scripts/tmdb.ts` | 1d. `Film` type and `getFilm(id)` with a disk cache |
| `scripts/enrich.ts` | 1d/1e. `GraphData` type; enriches and writes the combined JSON |
| `app/layout.tsx` | Next.js HTML shell (dark background) |
| `app/page.tsx` | Server Component: reads JSON, builds graph nodes and links |
| `app/Graph.tsx` | Client Component: draws the graph with `react-force-graph-2d` |
| `app/states.ts` | `filmState` (pure), `latestPerMember`, state colours and thresholds |
| `scripts/check-states.ts` | Self-check for `filmState`, plus counts on real data |
| `data/` | Generated files. Git-ignored, safe to delete and rebuild |
| `.env.local` | `TMDB_API_KEY`. Git-ignored, never sent to the browser |

---

## 5. Concepts, step by step

### Step 1: the data script

**Running TypeScript directly (`tsx`).** Node can't run `.ts` files on its own here, so `tsx` compiles them on the fly. `"type": "module"` in `package.json` means files use `import`/`export` (ES modules) rather than the older `require`. ES modules also allow **top-level `await`**, which is why the scripts can `await fetch(...)` without wrapping everything in an `async function`.

**Reading command-line arguments.** `process.argv` is `[pathToNode, pathToScript, ...yourArgs]`, so `process.argv.slice(2)` gives just the usernames. See `scripts/fetch-feeds.ts`.

**Being gentle with a website.** In `fetch-feeds.ts` the `await` sits *inside* a `for` loop, so each request finishes before the next starts. A `sleep` from `node:timers/promises` adds a 2 s gap. The opposite, `Promise.all(usernames.map(fetch))`, would fire every request at once, which is exactly what `CLAUDE.md` says not to do.

**Validating input that becomes a URL or file name.** Usernames are checked against `/^[A-Za-z0-9_]+$/` before use. Without this, a "username" like `../../something` could write files outside `data/`.

**Parsing XML, and the "1917" trap.** `fast-xml-parser` converts tag text that looks like a number into a number by default, so the film *1917* would become the number `1917`. `parseTagValue: false` keeps everything as text, and `toNumber()` in `scripts/rss.ts` converts only the fields that really are numbers. Note the explicit empty-string check: `Number("")` is `0`, not "nothing".

`isArray: (tag) => tag === "item"` forces `<item>` to always be an array. Otherwise a feed with exactly one item would give you an object, not a one-element array, and `.filter` would crash.

**One normalised shape (`WatchEntry`).** Every data source must output the same type. The `source: "rss" | "csv" | "api"` field is a **union of string literals**: TypeScript will reject any other string. `"rss" as const` in the parser tells TypeScript to treat the value as that exact literal, not just any `string`.

**`?.` and `??`.** `parser.parse(xml)?.rss?.channel?.item ?? []` reads: "walk down these properties, stop with `undefined` if any is missing, and if the result is `undefined` or `null`, use `[]` instead."

**A disk cache.** `getFilm` in `scripts/tmdb.ts` first tries to read `data/tmdb/<id>.json`. If `readFile` throws (file missing), it fetches from TMDB and writes the file. Film details almost never change, so after the first run, `enrich` makes zero TMDB requests for known films.

**Secrets in environment variables.** The TMDB key lives in `.env.local`. The `enrich` script runs with `tsx --env-file=.env.local`, which loads it into `process.env.TMDB_API_KEY`. The code never contains the key, and `.env.local` is git-ignored.

**Counting with `Map` and de-duplicating with `Set`.** `enrich.ts` collects TMDB ids in a `Set` (adding the same id twice keeps one copy). `countNames` uses a `Map` from name to count: `counts.set(name, (counts.get(name) ?? 0) + 1)`.

**Storing films by id.** `graph-data.json` keeps `films` as an object keyed by TMDB id rather than a list. A film watched by three members is stored once, and looking one up is `films[id]` instead of a search.

### Step 2: the graph UI

**Server Components vs Client Components (Next.js App Router).** Files in `app/` are **Server Components** by default: they run on the server, can read files with `node:fs`, and send finished HTML to the browser. `app/page.tsx` is one; that's how it reads `data/graph-data.json`.

A file starting with `"use client"` is a **Client Component**: its code is shipped to the browser and can use state, event handlers, `window` and `<canvas>`. `app/Graph.tsx` is one.

Data passes from server to client as **props**, and those props must be plain, serialisable data (strings, numbers, arrays, plain objects). No functions, no class instances.

**`dynamic(..., { ssr: false })`.** Even Client Components are pre-rendered to HTML on the server once. `react-force-graph-2d` touches `window` the moment it loads, which doesn't exist on the server, so `Graph.tsx` loads it with `next/dynamic` and `ssr: false`: "only load this in the browser". In Next.js 16 this option is only allowed inside a Client Component. See `node_modules/next/dist/docs/01-app/02-guides/lazy-loading.md`.

**Force-directed graphs.** You give the library `{ nodes, links }`. Each `link` has a `source` and `target` node id. `d3-force` then simulates physics: links act like springs, every node repels every other, and the layout settles after a second or two. Nodes with lots of shared links end up close together.

**Drawing on top of nodes.** `nodeCanvasObject` gets the canvas context and a `scale` (current zoom). `Graph.tsx` uses it with `nodeCanvasObjectMode="after"` to write genre names under hubs. Font size is divided by `scale` so text stays readable when you zoom.

**Film states (`app/states.ts`).** Each film gets one colour from `filmState(mine, friends)`, a **pure function**: same input, same output, no side effects. That's why `scripts/check-states.ts` can test it with plain `assert` calls and no browser.

| State | Colour | Rule |
|---|---|---|
| Synced | green | I hearted it and at least one friend hearted it |
| Hot Match | orange | I haven't logged it; friends' star average ≥ 3.5 |
| Guilty Pleasure | purple | I hearted it; friends' star average ≤ 2.0 |
| Landmine | red | I haven't logged it; friends' star average ≤ 2.0 |
| Unexplored | blue | I haven't logged it; a friend has, but no strong signal |
| (none) | grey | Anything else, e.g. I watched it without a heart |

- The `if` checks run in **precedence order**, and the first `return` wins. That one ordering settles every film that could match two states.
- **"Liked" means the heart** (`liked: true`), never a star count. Stars feed the averages; hearts feed Synced and Guilty Pleasure.
- The average covers **all** friends who gave stars. Friends rating 4.5 and 1.5 average 3.0, which makes the film Unexplored, not Hot Match. The spec's original formula averaged only the high ratings and would have called it a Hot Match.
- `latestPerMember` keeps each person's newest entry, so a rewatch doesn't count twice. Dates in `"YYYY-MM-DD"` form sort correctly as plain strings, so no date parsing is needed.
- `ratings.reduce((a, b) => a + b, 0)` adds up an array; the `0` is the starting total, so an empty array returns 0 instead of throwing an error.
- `mine?.liked` is `undefined` (falsy) when `mine` is `null`, so "I haven't logged it" and "I didn't heart it" both fail the Synced check without extra code.

**Hover spotlight (step 2d).** `onNodeHover` stores the hovered node's id in React state (`useState`). Changing state re-renders the component, so `nodeColor` and `linkColor` run again: nodes that are neither the hovered one nor its neighbours get `"33"` added to their hex colour (`#FF8000` becomes `#FF800033`, about 20% opacity). Neighbours come from a `Map<id, Set<id>>` built once from the links.

**Pinning a genre.** Two pieces of state: `hover` (what the mouse is on) and `pinnedId` (the genre you clicked). One line decides where the spotlight goes:

```ts
const focusId = ringId ?? hover?.id ?? pinnedId;
```

Read it as: a film row hovered in the panel wins; otherwise whatever node the mouse is on; otherwise the pinned genre. `??` picks the first value that isn't `null`/`undefined`. So hovering any film (row or dot) lights up its genres, hovering another genre previews it, and moving off returns to the pin.

The canvas only hears mouse moves *over the canvas*. When the mouse slides from a node straight onto the panel, the graph never reports "left the node", so `hover` goes stale. `onMouseEnter` on the panel clears it. `setPinnedId((current) => current === node.id ? null : node.id)` uses the *updater* form of a state setter: React passes in the current value, which makes "click again to unpin" a one-liner. **Why the film names moved to a panel.** Drawing titles on the canvas overlapped badly, because a genre's films cluster tightly around its hub. A plain HTML list (`<aside>` with a `<ul>`) is always readable, scrolls, and can be sorted. Two canvas/HTML links keep it connected to the graph:
- `pinnedFilms` (a `useMemo`) takes the pinned hub's neighbours and sorts them with `STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) || a.label.localeCompare(b.label)`. A sort comparator returns a negative, zero or positive number; `||` falls through to the A–Z comparison only when the states tie (difference `0`).
- Hovering a row sets `ringId`; `nodeCanvasObject` draws a white circle round the node with that id. HTML and canvas share one piece of React state, so they stay in sync.

**`useMemo` keeps objects stable.** Every render runs the whole function again, so `{ nodes, links }` written inline would be a *new* object each time. The graph library sees new data and restarts the layout, which would happen on every hover. `useMemo(() => ..., [nodes, links])` returns the same object until `nodes` or `links` change.

**`useRef` vs `useState`.** Both survive re-renders. Changing state triggers a re-render; changing `ref.current` doesn't. The graph instance and the "already zoomed?" flag are refs because nothing on screen depends on them directly.

**The library rewrites your links.** Once the simulation starts, each link's `source`/`target` changes from an id string to the node object itself. `idOf()` in `Graph.tsx` handles both forms.

**Tuning the forces.** `fg.d3Force("charge")` is the repulsion between nodes: more negative pushes harder. Hubs use -400 and films -20, so hubs spread apart while films stay clustered around them. `distanceMax(200)` limits how far the push reaches; without it, the Documentary hub (few links) was pushed off-screen. `fg.d3Force("link").distance(40)` is the spring length. After changing forces, `d3ReheatSimulation()` restarts the layout so they take effect.

**Type casts `(n as GraphNode)`.** The library types its nodes loosely, so callbacks receive a generic node. The cast tells TypeScript "this is one of our `GraphNode`s".

---

## 6. What we learned about the data

**Letterboxd RSS** (`https://letterboxd.com/<user>/rss/`)
- About 50 diary items plus any lists. Lists have no film fields and are skipped.
- Useful fields: `letterboxd:filmTitle`, `filmYear`, `watchedDate` (`YYYY-MM-DD`), `memberRating` (e.g. `3.5`), `memberLike` and `rewatch` (`"Yes"`/`"No"`), and `tmdb:movieId`. The TMDB id comes free, so RSS needs no title matching.
- How far back 50 entries reach varies a lot: 16 months for one member, 7 for another. This is why "unseen" can't rely on RSS (see `CLAUDE.md` section 1).
- Not seen yet: an unrated entry, or a TV item.

**TMDB**
- Use `api.tmdb.org`. Jio blocks `api.themoviedb.org`.
- `/movie/{id}?append_to_response=keywords` gets details and keywords in one request.
- The credential can be a short API key (goes in the URL) or a long read-access token starting `eyJ` (goes in an `Authorization: Bearer` header). `tmdb.ts` handles both.
- 92 films: 16 genres, about 2.6 genres per film; Drama (42) and Comedy (41) dominate.
- 910 distinct keywords, the most common on only 12 films. The top 15 include mood tags ("amused", "adoring") and "aftercreditsstinger", so keyword hubs will need a blocklist.

**The graph so far**
- Drama and Comedy hubs used to overlap in the centre; fixed in step 2d by tuning forces.
- States on current data (2 members, 92 films): 28 Hot Match, 13 Unexplored, 1 Landmine, 50 grey, 0 Synced. Only 8 films are logged by both members, and anshumaan255 hearted 3 of 50 entries (my friend: 45). Most of "my" films are grey because they have no heart, or no friend has logged them.

---

## 7. Gotchas we hit

| Problem | Fix |
|---|---|
| Film titles like "1917" parsed as numbers | `parseTagValue: false` and convert numbers explicitly |
| `api.themoviedb.org` unreachable on Jio | Use `api.tmdb.org` |
| `create-next-app` won't run in a non-empty folder | Installed `next`, `react`, `react-dom` by hand and wrote `app/layout.tsx` + `app/page.tsx` |
| Next.js didn't add `app/` to `tsconfig.json` `include` | Added `"app"` and `"next-env.d.ts"` manually |
| `next dev` creates `AGENTS.md`, `.next/`, `next-env.d.ts` | Expected. `.next/` and `next-env.d.ts` are git-ignored; `AGENTS.md` gets re-created if deleted |
| `ssr: false` errors in a Server Component | Put `dynamic(..., { ssr: false })` in a `"use client"` file |
| `react-force-graph-2d` types reject a callback `ref` | Pass a `useRef` object; set forces on the first `onEngineTick` |
| Drama/Comedy hubs overlapping | Stronger hub repulsion (-400) |
| Documentary hub flung off-screen | `distanceMax(200)` on the charge force |
| "message channel closed" errors in the console | Comes from a Chrome extension, not the app. Ignore |

---

## 8. Open questions

- **Guilty Pleasure rule** (I hearted it, friends average ≤ 2.0) and **grey for films matching no state** are defaults, not confirmed. The original spec isn't in this folder to check against.
- Thresholds 3.5 / 2.0 are first guesses; tune once there is more data.
- **Unrated entries and TV items**: how they look in a real feed.
- **Letterboxd API access**: applied for, no reply.

---

## 9. Glossary

- **Diary entry**: one logged watch on Letterboxd (film, date, optional rating, like).
- **TMDB**: The Movie Database, a free film metadata API (genres, keywords, posters).
- **Hub**: a big node a film links to (a genre now; top keywords later).
- **Normalise**: convert different raw inputs into one agreed shape (`WatchEntry`).
- **SSR**: server-side rendering, which means building a page's HTML on the server before the browser runs any JavaScript.
- **Force-directed layout**: positioning nodes by simulating springs (links) and repulsion.
- **TTL**: time to live, meaning how long a cached item is trusted before re-fetching.
