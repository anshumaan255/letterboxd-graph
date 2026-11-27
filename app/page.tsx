// Step 2b: turn data/graph-data.json into nodes and links, and draw them.
//
// This is a Server Component: it reads the file on the server and passes
// plain arrays to the Graph component, which runs in the browser.

import { readFile } from "node:fs/promises";
import type { GraphData } from "../scripts/enrich";
import Graph, { type GraphNode, type GraphLink } from "./Graph";
import { filmState, latestPerMember } from "./states";

export default async function Home() {
  const data: GraphData = JSON.parse(await readFile("data/graph-data.json", "utf8"));

  const nodes: GraphNode[] = [];
  const links: GraphLink[] = [];
  const genres = new Set<string>();

  const [me] = data.members;

  // One node per film, coloured by its state and linked to each of its genres.
  for (const film of Object.values(data.films)) {
    const id = `film-${film.tmdbId}`;
    const entries = latestPerMember(data.entries.filter((e) => e.tmdbId === film.tmdbId));
    const state = filmState(
      entries.find((e) => e.member === me) ?? null,
      entries.filter((e) => e.member !== me),
    );
    nodes.push({ id, label: `${film.title} (${film.year ?? "?"})`, kind: "film", state, genres: film.genres });
    for (const genre of film.genres) {
      genres.add(genre);
      links.push({ source: id, target: `genre-${genre}` });
    }
  }
  // One hub node per genre seen above.
  for (const genre of genres) {
    nodes.push({ id: `genre-${genre}`, label: genre, kind: "genre", state: null, genres: [] });
  }

  return <Graph nodes={nodes} links={links} />;
}
