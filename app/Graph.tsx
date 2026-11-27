"use client";
// The interactive graph. "use client" makes this a Client Component: it is
// sent to the browser and runs there, which a <canvas> drawing library needs.

import dynamic from "next/dynamic";
import { useMemo, useRef, useState } from "react";
import type { ForceGraphMethods } from "react-force-graph-2d";
import { STATE_COLOURS, STATE_LABELS, type FilmState } from "./states";

// ssr: false = never run this library on the server. It touches `window`
// as soon as it loads, which does not exist outside the browser.
const ForceGraph2D = dynamic(() => import("react-force-graph-2d"), { ssr: false });

export type GraphNode = {
  id: string;
  label: string; // "Title (year)" for films, the genre name for hubs
  kind: "film" | "genre";
  state: FilmState | null;
  genres: string[]; // a film's genres, for its tooltip; empty for hubs
};
export type GraphLink = { source: string; target: string };

// Once the simulation starts, the library swaps a link's source/target id
// strings for the node objects themselves. This reads the id either way.
const idOf = (end: unknown) => (typeof end === "object" && end !== null ? (end as GraphNode).id : (end as string));

const FADED = "33"; // hex alpha appended to a colour: about 20% opacity
const GREY = "#556677"; // films with no state

// Panel sort order: states in precedence order, then films with no state.
const STATE_ORDER: (FilmState | null)[] = [...(Object.keys(STATE_LABELS) as FilmState[]), null];

const panelStyle: React.CSSProperties = {
  position: "fixed", top: 16, right: 16, bottom: 16, width: 300, overflowY: "auto",
  padding: 16, background: "rgba(20,24,28,0.92)", border: "1px solid #2c3440", borderRadius: 8,
};
const closeStyle: React.CSSProperties = {
  background: "none", border: "none", color: "#aaa", fontSize: 22, cursor: "pointer", lineHeight: 1,
};

export default function Graph({ nodes, links }: { nodes: GraphNode[]; links: GraphLink[] }) {
  // Same object on every render. A new one would make the library restart the layout.
  const graphData = useMemo(() => ({ nodes, links }), [nodes, links]);

  // Every node's direct neighbours, built once: id -> set of linked ids.
  const neighbours = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const l of links) {
      const [a, b] = [idOf(l.source), idOf(l.target)];
      if (!map.has(a)) map.set(a, new Set());
      if (!map.has(b)) map.set(b, new Set());
      map.get(a)!.add(b);
      map.get(b)!.add(a);
    }
    return map;
  }, [links]);

  const [hover, setHover] = useState<GraphNode | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null); // genre picked by clicking

  const [ringId, setRingId] = useState<string | null>(null); // film whose panel row is hovered

  // Which node the spotlight is on: whatever the mouse is on (a node on the
  // graph, or a film's row in the panel), otherwise the pinned genre.
  // Hovering a film lights up its genres; moving off returns to the pin.
  const focusId = ringId ?? hover?.id ?? pinnedId;

  // True when nothing is in focus, or the node is the focus or next to it.
  const lit = (id: string) => focusId === null || id === focusId || !!neighbours.get(focusId)?.has(id);

  // The pinned genre's films for the side panel, grouped by state, then A-Z.
  const pinnedFilms = useMemo(() => {
    if (!pinnedId) return [];
    const ids = neighbours.get(pinnedId) ?? new Set<string>();
    return nodes
      .filter((n) => ids.has(n.id))
      .sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) || a.label.localeCompare(b.label));
  }, [pinnedId, neighbours, nodes]);

  const fgRef = useRef<ForceGraphMethods | undefined>(undefined); // the graph instance
  const forcesSet = useRef(false); // custom forces applied yet?
  const fitted = useRef(false); // zoom to fit only after the first layout

  return (
    <>
    <ForceGraph2D
      ref={fgRef}
      // The first simulation tick is the first moment the instance is sure to
      // exist, so set the forces there (once), then restart the layout with them.
      onEngineTick={() => {
        const fg = fgRef.current;
        if (!fg || forcesSet.current) return;
        forcesSet.current = true;
        // Hubs push hard so Drama and Comedy don't sit on top of each other;
        // films push gently so they stay clustered round their genres.
        // distanceMax: the push only reaches 200px, so a lightly linked hub
        // (Documentary) isn't flung off to the edge of the screen.
        fg.d3Force("charge")
          ?.strength((n: GraphNode) => (n.kind === "genre" ? -400 : -20))
          .distanceMax(200);
        fg.d3Force("link")?.distance(40);
        fg.d3ReheatSimulation();
      }}
      // The layout has settled. Zoom to fit the first time only, so dragging
      // a node later doesn't move the camera.
      onEngineStop={() => {
        if (fitted.current) return;
        fitted.current = true;
        fgRef.current?.zoomToFit(400, 40);
      }}
      graphData={graphData}
      backgroundColor="#14181c"
      nodeVal={(n) => ((n as GraphNode).kind === "genre" ? 8 : 1)} // hubs are bigger
      nodeColor={(n) => {
        const node = n as GraphNode;
        const colour = node.kind === "genre" ? "#ffffff" : node.state ? STATE_COLOURS[node.state] : GREY;
        return lit(node.id) ? colour : colour + FADED;
      }}
      linkColor={(l) => {
        if (focusId === null) return "rgba(255,255,255,0.08)";
        const touches = idOf(l.source) === focusId || idOf(l.target) === focusId;
        return touches ? "rgba(255,255,255,0.6)" : "rgba(255,255,255,0.02)";
      }}
      onNodeHover={(n) => setHover((n as GraphNode) ?? null)}
      // Click a genre to pin it; click it again to unpin. Clicking a film does nothing.
      onNodeClick={(n) => {
        const node = n as GraphNode;
        if (node.kind === "genre") setPinnedId((current) => (current === node.id ? null : node.id));
      }}
      onBackgroundClick={() => setPinnedId(null)} // click empty space to unpin
      // Hover tooltip: a film shows its genres too.
      nodeLabel={(n) => {
        const node = n as GraphNode;
        return node.kind === "film" ? `${node.label}<br>${node.genres.join(" · ")}` : node.label;
      }}
      // Drawn on the canvas after the library draws each circle:
      // genre names, and a ring round the film whose panel row is hovered.
      nodeCanvasObjectMode={() => "after"}
      nodeCanvasObject={(n, ctx, scale) => {
        const node = n as GraphNode & { x: number; y: number };
        if (node.kind === "genre") {
          ctx.font = `${12 / scale}px sans-serif`;
          ctx.fillStyle = lit(node.id) ? "#fff" : "#ffffff" + FADED;
          ctx.textAlign = "center";
          ctx.fillText(node.label, node.x, node.y + 14 / scale + 4);
        } else if (node.id === ringId) {
          ctx.beginPath();
          ctx.arc(node.x, node.y, 8, 0, 2 * Math.PI);
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 2 / scale;
          ctx.stroke();
        }
      }}
    />

    {pinnedId ? (
      // Side panel: the pinned genre's films, readable as a list instead of on the canvas.
      // onMouseEnter: the canvas never hears that the mouse left a node when it
      // moves onto this panel, so clear that stale hover here.
      <aside style={panelStyle} onMouseEnter={() => setHover(null)}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>
            {pinnedId.replace("genre-", "")} <span style={{ color: "#789", fontWeight: "normal" }}>{pinnedFilms.length} films</span>
          </h2>
          <button onClick={() => setPinnedId(null)} aria-label="Close" style={closeStyle}>×</button>
        </div>
        <ul style={{ listStyle: "none", padding: 0, margin: "12px 0 0" }}>
          {pinnedFilms.map((film) => (
            <li
              key={film.id}
              onMouseEnter={() => setRingId(film.id)}
              onMouseLeave={() => setRingId(null)}
              style={{ display: "flex", gap: 8, alignItems: "center", padding: "3px 4px", fontSize: 13, borderRadius: 4,
                background: film.id === ringId ? "rgba(255,255,255,0.08)" : "transparent" }}
            >
              <span style={{ width: 8, height: 8, borderRadius: "50%", flexShrink: 0,
                background: film.state ? STATE_COLOURS[film.state] : GREY }} />
              <span style={{ flex: 1 }}>
                {film.label}
                {film.id === ringId && (
                  <span style={{ display: "block", color: "#9ab", fontSize: 11 }}>{film.genres.join(" · ")}</span>
                )}
              </span>
              <span style={{ color: "#789", fontSize: 11 }}>{film.state ? STATE_LABELS[film.state] : ""}</span>
            </li>
          ))}
        </ul>
      </aside>
    ) : (
      <p style={{ position: "fixed", bottom: 12, right: 16, margin: 0, fontSize: 12, color: "#789" }}>
        Hover to spotlight · click a genre to list its films
      </p>
    )}
    </>
  );
}
