import { describe, expect, it } from "vitest";
import {
  computeAutoLayout,
  computeNextStudyCandidates,
  computeSelectionFocus,
  wouldCreateHierarchicalCycle,
  type AutoLayoutResult,
  type LayoutEdgeInput,
  type LayoutNodeInput,
} from "../../modules/roadmap/layout";

function assertZeroOverlap(result: AutoLayoutResult) {
  const rects = [...result.nodes.values()];
  for (const rect of rects) {
    expect(Number.isFinite(rect.x)).toBe(true);
    expect(Number.isFinite(rect.y)).toBe(true);
    expect(rect.width).toBeGreaterThan(0);
    expect(rect.height).toBeGreaterThan(0);
  }
  for (let i = 0; i < rects.length; i++) {
    const a = rects[i];
    for (let j = i + 1; j < rects.length; j++) {
      const b = rects[j];
      const overlapsX = a.x < b.x + b.width && b.x < a.x + a.width;
      const overlapsY = a.y < b.y + b.height && b.y < a.y + a.height;
      expect(overlapsX && overlapsY, `Nodes ${a.id} and ${b.id} overlap`).toBe(false);
    }
  }
}

const sampleNodes: LayoutNodeInput[] = [
  { id: "http", title: "HTTP", status: "LEARNED" },
  { id: "auth", title: "Authentication", status: "LEARNING" },
  { id: "session", title: "Session", status: "NOT_STARTED" },
  { id: "cookie", title: "Cookie", status: "NOT_STARTED" },
  { id: "oauth", title: "OAuth", status: "NOT_STARTED" },
  { id: "auth-code", title: "Authorization Code", status: "NOT_STARTED" },
  { id: "pkce", title: "PKCE", status: "NOT_STARTED" },
  { id: "db", title: "Database", status: "NOT_STARTED" },
  { id: "cache", title: "Redis Cache", status: "NOT_STARTED" },
];

const sampleEdges: LayoutEdgeInput[] = [
  { id: "e1", sourceId: "http", targetId: "auth", type: "PREREQUISITE" },
  { id: "e2", sourceId: "auth", targetId: "session", type: "PARENT" },
  { id: "e3", sourceId: "auth", targetId: "cookie", type: "PARENT" },
  { id: "e4", sourceId: "auth", targetId: "oauth", type: "PREREQUISITE" },
  { id: "e5", sourceId: "oauth", targetId: "auth-code", type: "PARENT" },
  { id: "e6", sourceId: "oauth", targetId: "pkce", type: "PREREQUISITE" },
];

describe("computeAutoLayout", () => {
  it("is deterministic regardless of node and edge input order in both LR and TB", () => {
    for (const direction of ["LR", "TB"] as const) {
      const a = computeAutoLayout(sampleNodes, sampleEdges, direction);
      const b = computeAutoLayout([...sampleNodes].reverse(), [...sampleEdges].reverse(), direction);
      expect([...a.nodes.entries()]).toEqual([...b.nodes.entries()]);
      expect([...a.edges.entries()]).toEqual([...b.edges.entries()]);
      expect(a.isolatedArea).toEqual(b.isolatedArea);
      assertZeroOverlap(a);
    }
  });

  it("respects strict topological rank direction in LR and TB", () => {
    const lr = computeAutoLayout(sampleNodes, sampleEdges, "LR");
    assertZeroOverlap(lr);
    for (const edge of sampleEdges) {
      const src = lr.nodes.get(edge.sourceId)!;
      const dst = lr.nodes.get(edge.targetId)!;
      expect(src.x).toBeLessThan(dst.x);
      expect(lr.edges.get(edge.id)).toMatchObject({ sourceSide: "right", targetSide: "left", cyclicFallback: false });
    }

    const tb = computeAutoLayout(sampleNodes, sampleEdges, "TB");
    assertZeroOverlap(tb);
    for (const edge of sampleEdges) {
      const src = tb.nodes.get(edge.sourceId)!;
      const dst = tb.nodes.get(edge.targetId)!;
      expect(src.y).toBeLessThan(dst.y);
      expect(tb.edges.get(edge.id)).toMatchObject({ sourceSide: "bottom", targetSide: "top", cyclicFallback: false });
    }
  });

  it("places isolated topics into a non-overlapping isolated area below the hierarchy", () => {
    const result = computeAutoLayout(sampleNodes, sampleEdges, "LR");
    expect(result.isolatedArea).not.toBeNull();
    expect(result.isolatedArea!.nodeIds).toEqual(["db", "cache"]);

    const maxHierarchyBottom = Math.max(
      ...[...result.nodes.values()].filter((n) => !n.isolated).map((n) => n.y + n.height),
    );
    expect(result.isolatedArea!.y).toBeGreaterThan(maxHierarchyBottom);
    for (const isolatedId of result.isolatedArea!.nodeIds) {
      const pos = result.nodes.get(isolatedId)!;
      expect(pos.isolated).toBe(true);
      expect(pos.x).toBeGreaterThanOrEqual(result.isolatedArea!.x);
      expect(pos.y).toBeGreaterThanOrEqual(result.isolatedArea!.y);
      expect(pos.x + pos.width).toBeLessThanOrEqual(result.isolatedArea!.x + result.isolatedArea!.width);
      expect(pos.y + pos.height).toBeLessThanOrEqual(result.isolatedArea!.y + result.isolatedArea!.height);
    }
    assertZeroOverlap(result);
  });

  it("keeps hierarchical layout completely unchanged when RELATED edges are added", () => {
    const withoutRelated = computeAutoLayout(sampleNodes, sampleEdges, "LR");
    const withRelated = computeAutoLayout(
      sampleNodes,
      [
        ...sampleEdges,
        { id: "r1", sourceId: "cookie", targetId: "session", type: "RELATED" },
        { id: "r2", sourceId: "pkce", targetId: "http", type: "RELATED" },
        { id: "r3", sourceId: "db", targetId: "session", type: "RELATED" },
      ],
      "LR",
    );
    for (const node of sampleNodes) {
      if (node.id === "db" || node.id === "cache") continue;
      expect(withRelated.nodes.get(node.id)).toEqual(withoutRelated.nodes.get(node.id));
    }
    expect(withRelated.edges.get("r1")).toBeDefined();
    expect(withRelated.edges.get("r2")).toBeDefined();
    expect(withRelated.edges.get("r3")).toBeDefined();
    assertZeroOverlap(withRelated);
  });

  it("routes RELATED edges cleanly around intermediate nodes and avoids the primary corridor", () => {
    // 3 siblings in the same column in LR: top (A), middle (B), bottom (C) under root R.
    const nodes: LayoutNodeInput[] = [
      { id: "r", title: "Root" },
      { id: "a", title: "A" },
      { id: "b", title: "B" },
      { id: "c", title: "C" },
      { id: "d", title: "D" },
    ];
    const edges: LayoutEdgeInput[] = [
      { id: "h1", sourceId: "r", targetId: "a", type: "PREREQUISITE" },
      { id: "h2", sourceId: "r", targetId: "b", type: "PREREQUISITE" },
      { id: "h3", sourceId: "r", targetId: "c", type: "PREREQUISITE" },
      { id: "h4", sourceId: "b", targetId: "d", type: "PREREQUISITE" },
      // Same-column with B in between -> bypass arc on right->right
      { id: "rel-skip-col", sourceId: "a", targetId: "c", type: "RELATED" },
      // Same-column adjacent -> direct bottom->top
      { id: "rel-adj-col", sourceId: "a", targetId: "b", type: "RELATED" },
      // Same-row with B in between -> bypass arc on top->top
      { id: "rel-skip-row", sourceId: "r", targetId: "d", type: "RELATED" },
    ];
    const lr = computeAutoLayout(nodes, edges, "LR");
    expect(lr.edges.get("rel-skip-col")).toMatchObject({ sourceSide: "right", targetSide: "right" });
    expect(lr.edges.get("rel-skip-col")?.arcOffset).toBeGreaterThan(0);
    expect(lr.edges.get("rel-adj-col")).toMatchObject({ sourceSide: "bottom", targetSide: "top" });
    expect(lr.edges.get("rel-skip-row")).toMatchObject({ sourceSide: "top", targetSide: "top" });
    expect(lr.edges.get("rel-skip-row")?.arcOffset).toBeGreaterThan(0);
    assertZeroOverlap(lr);
  });

  it("arranges isolated-only maps (including 24-node grids) cleanly with zero overlaps", () => {
    const nodes = Array.from({ length: 24 }, (_, i) => ({ id: `n${i}`, title: `Topic ${i}` }));
    for (const direction of ["LR", "TB"] as const) {
      const result = computeAutoLayout(nodes, [], direction);
      expect(result.nodes.size).toBe(24);
      expect(result.isolatedArea).toBeNull();
      assertZeroOverlap(result);
    }
  });

  it("lays out multiple disconnected hierarchical components cleanly without overlap", () => {
    const nodes: LayoutNodeInput[] = [
      { id: "a1", title: "HTTP" },
      { id: "a2", title: "TLS" },
      { id: "b1", title: "SQL" },
      { id: "b2", title: "Index" },
      { id: "b3", title: "Transaction" },
    ];
    const edges: LayoutEdgeInput[] = [
      { id: "e1", sourceId: "a1", targetId: "a2", type: "PREREQUISITE" },
      { id: "e2", sourceId: "b1", targetId: "b2", type: "PREREQUISITE" },
      { id: "e3", sourceId: "b2", targetId: "b3", type: "PREREQUISITE" },
    ];
    for (const direction of ["LR", "TB"] as const) {
      const result = computeAutoLayout(nodes, edges, direction);
      assertZeroOverlap(result);
    }
  });

  it("handles legacy cycles, self-loops, duplicates, dangling edges, and empty inputs safely", () => {
    expect(computeAutoLayout([], [], "LR").nodes.size).toBe(0);

    const cyclicNodes: LayoutNodeInput[] = [
      { id: "a", title: "A" },
      { id: "b", title: "B" },
      { id: "c", title: "C" },
      { id: "a", title: "A duplicate" },
    ];
    const cyclicEdges: LayoutEdgeInput[] = [
      { id: "e1", sourceId: "a", targetId: "b", type: "PREREQUISITE" },
      { id: "e2", sourceId: "b", targetId: "c", type: "PREREQUISITE" },
      { id: "e3", sourceId: "c", targetId: "a", type: "PREREQUISITE" },
      { id: "self", sourceId: "a", targetId: "a", type: "PREREQUISITE" },
      { id: "dangling", sourceId: "a", targetId: "missing", type: "PREREQUISITE" },
    ];
    for (const direction of ["LR", "TB"] as const) {
      const result = computeAutoLayout(cyclicNodes, cyclicEdges, direction);
      expect(result.nodes.size).toBe(3);
      expect(result.edges.has("self")).toBe(false);
      expect(result.edges.has("dangling")).toBe(false);
      expect([...result.edges.values()].some((e) => e.cyclicFallback)).toBe(true);
      assertZeroOverlap(result);
    }
  });
});

describe("wouldCreateHierarchicalCycle", () => {
  it("detects direct, transitive, mixed PREREQUISITE/PARENT cycles and self-links", () => {
    expect(wouldCreateHierarchicalCycle(sampleEdges, "http", "http")).toBe(true);
    expect(wouldCreateHierarchicalCycle(sampleEdges, "auth", "http")).toBe(true);
    expect(wouldCreateHierarchicalCycle(sampleEdges, "pkce", "http")).toBe(true);
    expect(wouldCreateHierarchicalCycle(sampleEdges, "auth-code", "auth")).toBe(true);
    expect(wouldCreateHierarchicalCycle(sampleEdges, "http", "pkce")).toBe(false);
    expect(wouldCreateHierarchicalCycle(sampleEdges, "db", "http")).toBe(false);
  });

  it("ignores RELATED edges when checking hierarchical cycles", () => {
    const edges: LayoutEdgeInput[] = [{ id: "r1", sourceId: "a", targetId: "b", type: "RELATED" }];
    expect(wouldCreateHierarchicalCycle(edges, "b", "a")).toBe(false);
  });
});

describe("computeNextStudyCandidates", () => {
  it("marks unstarted nodes whose incoming prerequisites/parents are all LEARNED or empty", () => {
    const candidates = computeNextStudyCandidates(sampleNodes, sampleEdges);
    // HTTP is LEARNED, auth is LEARNING (not NOT_STARTED), children of auth are blocked, db & cache have no prerequisites.
    expect([...candidates].sort()).toEqual(["cache", "db"]);

    const afterAuthLearned = sampleNodes.map((n) => (n.id === "auth" ? { ...n, status: "LEARNED" as const } : n));
    const nextCandidates = computeNextStudyCandidates(afterAuthLearned, sampleEdges);
    expect([...nextCandidates].sort()).toEqual(["cache", "cookie", "db", "oauth", "session"]);
  });
});

describe("computeSelectionFocus", () => {
  it("highlights upstream ancestors, downstream descendants, and direct RELATED neighbors", () => {
    const edges: LayoutEdgeInput[] = [
      ...sampleEdges,
      { id: "rel1", sourceId: "oauth", targetId: "cookie", type: "RELATED" },
      { id: "rel2", sourceId: "db", targetId: "cache", type: "RELATED" },
    ];
    const focus = computeSelectionFocus("oauth", sampleNodes, edges)!;
    expect(focus).not.toBeNull();
    expect([...focus.upstreamIds].sort()).toEqual(["auth", "http"]);
    expect([...focus.downstreamIds].sort()).toEqual(["auth-code", "pkce"]);
    expect([...focus.relatedIds].sort()).toEqual(["cookie"]);
    expect(focus.highlightedNodeIds.has("session")).toBe(false);
    expect(focus.highlightedNodeIds.has("db")).toBe(false);
    expect(focus.highlightedEdgeIds.has("e1")).toBe(true);
    expect(focus.highlightedEdgeIds.has("e4")).toBe(true);
    expect(focus.highlightedEdgeIds.has("e5")).toBe(true);
    expect(focus.highlightedEdgeIds.has("e6")).toBe(true);
    expect(focus.highlightedEdgeIds.has("rel1")).toBe(true);
    expect(focus.highlightedEdgeIds.has("e2")).toBe(false);
    expect(focus.highlightedEdgeIds.has("rel2")).toBe(false);
  });
});
