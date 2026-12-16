import type { EdgeSide, LearningNode, RoadmapEdge } from "../../shared/roadmap";

export type LayoutDirection = "LR" | "TB";

export type LayoutNodeInput = {
  id: string;
  title: string;
  status?: LearningNode["status"];
};

export type LayoutEdgeInput = {
  id: string;
  sourceId: string;
  targetId: string;
  type: RoadmapEdge["type"];
};

export type PositionedNode = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rank: number;
  isolated: boolean;
};

export type RoutedEdge = {
  id: string;
  sourceSide: EdgeSide;
  targetSide: EdgeSide;
  cyclicFallback: boolean;
  /** Non-zero when a same-side bypass arc is used to avoid intermediate cards. */
  arcOffset?: number;
};

export type IsolatedArea = {
  x: number;
  y: number;
  width: number;
  height: number;
  nodeIds: string[];
};

export type AutoLayoutResult = {
  direction: LayoutDirection;
  nodes: Map<string, PositionedNode>;
  edges: Map<string, RoutedEdge>;
  isolatedArea: IsolatedArea | null;
  bounds: { width: number; height: number };
};

export type SelectionFocus = {
  selectedId: string;
  upstreamIds: Set<string>;
  downstreamIds: Set<string>;
  relatedIds: Set<string>;
  highlightedNodeIds: Set<string>;
  highlightedEdgeIds: Set<string>;
};

export const LAYOUT_METRICS = {
  nodeWidth: 232,
  nodeHeight: 118,
  rankGapLR: 108,
  laneGapLR: 36,
  rankGapTB: 88,
  laneGapTB: 44,
  componentGap: 76,
  isolatedTopGap: 92,
  isolatedPadX: 28,
  isolatedPadTop: 52,
  isolatedPadBottom: 28,
  isolatedColGap: 32,
  isolatedRowGap: 28,
} as const;

const EDGE_TYPE_ORDER: Record<RoadmapEdge["type"], number> = {
  PREREQUISITE: 0,
  PARENT: 1,
  RELATED: 2,
};

export function isHierarchicalEdge(type: RoadmapEdge["type"]): boolean {
  return type === "PREREQUISITE" || type === "PARENT";
}

function compareText(a: string, b: string): number {
  const byLocale = a.localeCompare(b, "ja");
  if (byLocale !== 0) return byLocale;
  return a === b ? 0 : a < b ? -1 : 1;
}

function compareNodeInputs(a: LayoutNodeInput, b: LayoutNodeInput): number {
  return compareText(a.title, b.title) || compareText(a.id, b.id);
}

/**
 * Checks whether adding a directed hierarchical edge `sourceId -> targetId`
 * would introduce a cycle among existing hierarchical edges (`PREREQUISITE`, `PARENT`).
 */
export function wouldCreateHierarchicalCycle(
  edges: readonly Pick<LayoutEdgeInput, "sourceId" | "targetId" | "type">[],
  sourceId: string,
  targetId: string,
): boolean {
  if (sourceId === targetId) return true;
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    if (!isHierarchicalEdge(edge.type) || edge.sourceId === edge.targetId) continue;
    const list = outgoing.get(edge.sourceId);
    if (list) list.push(edge.targetId);
    else outgoing.set(edge.sourceId, [edge.targetId]);
  }
  const visited = new Set<string>([targetId]);
  const queue = [targetId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const next of outgoing.get(current) ?? []) {
      if (next === sourceId) return true;
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

/**
 * Identifies unstarted topics whose hierarchical prerequisites/parents are all `LEARNED`
 * (or that have no incoming hierarchical edges).
 */
export function computeNextStudyCandidates(
  nodes: readonly Pick<LayoutNodeInput, "id" | "status">[],
  edges: readonly Pick<LayoutEdgeInput, "sourceId" | "targetId" | "type">[],
): Set<string> {
  const statusById = new Map<string, LearningNode["status"]>();
  for (const node of nodes) statusById.set(node.id, node.status ?? "NOT_STARTED");

  const incoming = new Map<string, string[]>();
  for (const edge of edges) {
    if (!isHierarchicalEdge(edge.type) || edge.sourceId === edge.targetId) continue;
    if (!statusById.has(edge.sourceId) || !statusById.has(edge.targetId)) continue;
    const list = incoming.get(edge.targetId);
    if (list) list.push(edge.sourceId);
    else incoming.set(edge.targetId, [edge.sourceId]);
  }

  const candidates = new Set<string>();
  for (const node of nodes) {
    if ((node.status ?? "NOT_STARTED") !== "NOT_STARTED") continue;
    const parents = incoming.get(node.id) ?? [];
    if (parents.every((parentId) => statusById.get(parentId) === "LEARNED")) {
      candidates.add(node.id);
    }
  }
  return candidates;
}

/**
 * Computes upstream (prerequisite/parent ancestors), downstream (subsequent descendants),
 * and directly related topics for focus highlighting when a node is selected.
 */
export function computeSelectionFocus(
  selectedId: string | undefined,
  nodes: readonly Pick<LayoutNodeInput, "id">[],
  edges: readonly LayoutEdgeInput[],
): SelectionFocus | null {
  if (!selectedId) return null;
  const nodeIds = new Set(nodes.map((node) => node.id));
  if (!nodeIds.has(selectedId)) return null;

  const incomingHier = new Map<string, LayoutEdgeInput[]>();
  const outgoingHier = new Map<string, LayoutEdgeInput[]>();
  const relatedEdges: LayoutEdgeInput[] = [];

  for (const edge of edges) {
    if (!nodeIds.has(edge.sourceId) || !nodeIds.has(edge.targetId) || edge.sourceId === edge.targetId) continue;
    if (isHierarchicalEdge(edge.type)) {
      const inList = incomingHier.get(edge.targetId);
      if (inList) inList.push(edge);
      else incomingHier.set(edge.targetId, [edge]);

      const outList = outgoingHier.get(edge.sourceId);
      if (outList) outList.push(edge);
      else outgoingHier.set(edge.sourceId, [edge]);
    } else {
      relatedEdges.push(edge);
    }
  }

  const upstreamIds = new Set<string>();
  const downstreamIds = new Set<string>();
  const relatedIds = new Set<string>();
  const highlightedEdgeIds = new Set<string>();

  const upQueue = [selectedId];
  const upVisited = new Set<string>([selectedId]);
  while (upQueue.length > 0) {
    const current = upQueue.shift()!;
    for (const edge of incomingHier.get(current) ?? []) {
      highlightedEdgeIds.add(edge.id);
      if (!upVisited.has(edge.sourceId)) {
        upVisited.add(edge.sourceId);
        upstreamIds.add(edge.sourceId);
        upQueue.push(edge.sourceId);
      }
    }
  }

  const downQueue = [selectedId];
  const downVisited = new Set<string>([selectedId]);
  while (downQueue.length > 0) {
    const current = downQueue.shift()!;
    for (const edge of outgoingHier.get(current) ?? []) {
      highlightedEdgeIds.add(edge.id);
      if (!downVisited.has(edge.targetId)) {
        downVisited.add(edge.targetId);
        downstreamIds.add(edge.targetId);
        downQueue.push(edge.targetId);
      }
    }
  }

  for (const edge of relatedEdges) {
    if (edge.sourceId === selectedId) {
      highlightedEdgeIds.add(edge.id);
      if (!upstreamIds.has(edge.targetId) && !downstreamIds.has(edge.targetId)) {
        relatedIds.add(edge.targetId);
      }
    } else if (edge.targetId === selectedId) {
      highlightedEdgeIds.add(edge.id);
      if (!upstreamIds.has(edge.sourceId) && !downstreamIds.has(edge.sourceId)) {
        relatedIds.add(edge.sourceId);
      }
    }
  }

  const highlightedNodeIds = new Set<string>([selectedId, ...upstreamIds, ...downstreamIds, ...relatedIds]);
  return { selectedId, upstreamIds, downstreamIds, relatedIds, highlightedNodeIds, highlightedEdgeIds };
}

function buildAcyclicHierarchicalEdges(
  nodeById: Map<string, LayoutNodeInput>,
  hierarchicalEdges: LayoutEdgeInput[],
): { dagEdges: LayoutEdgeInput[]; cyclicEdgeIds: Set<string> } {
  const sorted = [...hierarchicalEdges].sort((a, b) => {
    const aSrc = nodeById.get(a.sourceId)!;
    const bSrc = nodeById.get(b.sourceId)!;
    const aDst = nodeById.get(a.targetId)!;
    const bDst = nodeById.get(b.targetId)!;
    return (
      EDGE_TYPE_ORDER[a.type] - EDGE_TYPE_ORDER[b.type] ||
      compareNodeInputs(aSrc, bSrc) ||
      compareNodeInputs(aDst, bDst) ||
      compareText(a.id, b.id)
    );
  });

  const dagEdges: LayoutEdgeInput[] = [];
  const cyclicEdgeIds = new Set<string>();
  const adjacency = new Map<string, string[]>();

  const reaches = (start: string, goal: string): boolean => {
    const seen = new Set<string>([start]);
    const stack = [start];
    while (stack.length > 0) {
      const current = stack.pop()!;
      for (const next of adjacency.get(current) ?? []) {
        if (next === goal) return true;
        if (!seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
    return false;
  };

  for (const edge of sorted) {
    if (reaches(edge.targetId, edge.sourceId)) {
      cyclicEdgeIds.add(edge.id);
      continue;
    }
    dagEdges.push(edge);
    const list = adjacency.get(edge.sourceId);
    if (list) list.push(edge.targetId);
    else adjacency.set(edge.sourceId, [edge.targetId]);
  }

  return { dagEdges, cyclicEdgeIds };
}

function resolveRankPositions(
  orderedIds: string[],
  desired: Map<string, number>,
  pitch: number,
): Map<string, number> {
  const positions = new Map<string, number>();
  if (orderedIds.length === 0) return positions;

  // Pack forward respecting minimum separation `pitch`.
  let previous = -Infinity;
  for (const id of orderedIds) {
    const target = desired.get(id) ?? (previous === -Infinity ? 0 : previous + pitch);
    const placed = previous === -Infinity ? target : Math.max(target, previous + pitch);
    positions.set(id, placed);
    previous = placed;
  }

  // Re-center group toward the average desired position to avoid downward drift.
  let desiredSum = 0;
  let actualSum = 0;
  for (const id of orderedIds) {
    desiredSum += desired.get(id) ?? positions.get(id)!;
    actualSum += positions.get(id)!;
  }
  const shift = (desiredSum - actualSum) / orderedIds.length;
  for (const id of orderedIds) {
    positions.set(id, Math.round(positions.get(id)! + shift));
  }
  return positions;
}

function layoutComponent(
  componentIds: string[],
  componentEdges: LayoutEdgeInput[],
  nodeById: Map<string, LayoutNodeInput>,
  direction: LayoutDirection,
): {
  coords: Map<string, { primary: number; secondary: number; rank: number }>;
  primarySpan: number;
  secondarySpan: number;
} {
  const nodeSet = new Set(componentIds);
  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();
  for (const id of componentIds) {
    incoming.set(id, []);
    outgoing.set(id, []);
  }
  for (const edge of componentEdges) {
    if (!nodeSet.has(edge.sourceId) || !nodeSet.has(edge.targetId)) continue;
    outgoing.get(edge.sourceId)!.push(edge.targetId);
    incoming.get(edge.targetId)!.push(edge.sourceId);
  }

  // Deduplicate adjacency lists deterministically.
  const sortIds = (ids: string[]) =>
    [...new Set(ids)].sort((a, b) => compareNodeInputs(nodeById.get(a)!, nodeById.get(b)!));
  for (const id of componentIds) {
    incoming.set(id, sortIds(incoming.get(id)!));
    outgoing.set(id, sortIds(outgoing.get(id)!));
  }

  // 1. Longest-path rank assignment via Kahn topological order.
  const inDegree = new Map<string, number>();
  const rank = new Map<string, number>();
  const ready: string[] = [];
  for (const id of sortIds(componentIds)) {
    const deg = incoming.get(id)!.length;
    inDegree.set(id, deg);
    rank.set(id, 0);
    if (deg === 0) ready.push(id);
  }

  const topoOrder: string[] = [];
  while (ready.length > 0) {
    const current = ready.shift()!;
    topoOrder.push(current);
    const currentRank = rank.get(current)!;
    for (const next of outgoing.get(current)!) {
      if (currentRank + 1 > rank.get(next)!) {
        rank.set(next, currentRank + 1);
      }
      const remaining = inDegree.get(next)! - 1;
      inDegree.set(next, remaining);
      if (remaining === 0) {
        ready.push(next);
        ready.sort((a, b) => compareNodeInputs(nodeById.get(a)!, nodeById.get(b)!));
      }
    }
  }

  // Pull isolated roots closer to their earliest child when there are no incoming edges.
  for (const id of topoOrder) {
    if (incoming.get(id)!.length === 0 && outgoing.get(id)!.length > 0) {
      const minChildRank = Math.min(...outgoing.get(id)!.map((child) => rank.get(child)!));
      if (minChildRank > 1) rank.set(id, minChildRank - 1);
    }
  }

  // Normalize ranks to start at 0.
  const minRank = Math.min(...componentIds.map((id) => rank.get(id)!));
  let maxRank = 0;
  for (const id of componentIds) {
    const normalized = rank.get(id)! - minRank;
    rank.set(id, normalized);
    if (normalized > maxRank) maxRank = normalized;
  }

  const layers: string[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const id of sortIds(componentIds)) {
    layers[rank.get(id)!].push(id);
  }

  // 2. Barycenter crossing minimization (4 alternating sweeps).
  const orderIndex = new Map<string, number>();
  const refreshIndices = () => {
    for (const layer of layers) {
      layer.forEach((id, idx) => orderIndex.set(id, idx));
    }
  };
  refreshIndices();

  for (let pass = 0; pass < 4; pass++) {
    for (let r = 1; r <= maxRank; r++) {
      layers[r].sort((a, b) => {
        const aParents = incoming.get(a)!;
        const bParents = incoming.get(b)!;
        const aScore = aParents.length
          ? aParents.reduce((sum, p) => sum + (orderIndex.get(p) ?? 0), 0) / aParents.length
          : orderIndex.get(a)!;
        const bScore = bParents.length
          ? bParents.reduce((sum, p) => sum + (orderIndex.get(p) ?? 0), 0) / bParents.length
          : orderIndex.get(b)!;
        return aScore - bScore || compareNodeInputs(nodeById.get(a)!, nodeById.get(b)!);
      });
      refreshIndices();
    }
    for (let r = maxRank - 1; r >= 0; r--) {
      layers[r].sort((a, b) => {
        const aChildren = outgoing.get(a)!;
        const bChildren = outgoing.get(b)!;
        const aScore = aChildren.length
          ? aChildren.reduce((sum, c) => sum + (orderIndex.get(c) ?? 0), 0) / aChildren.length
          : orderIndex.get(a)!;
        const bScore = bChildren.length
          ? bChildren.reduce((sum, c) => sum + (orderIndex.get(c) ?? 0), 0) / bChildren.length
          : orderIndex.get(b)!;
        return aScore - bScore || compareNodeInputs(nodeById.get(a)!, nodeById.get(b)!);
      });
      refreshIndices();
    }
  }

  // 3. Coordinate assignment with guaranteed zero overlap.
  const primarySize = direction === "LR" ? LAYOUT_METRICS.nodeWidth : LAYOUT_METRICS.nodeHeight;
  const secondarySize = direction === "LR" ? LAYOUT_METRICS.nodeHeight : LAYOUT_METRICS.nodeWidth;
  const primaryPitch = primarySize + (direction === "LR" ? LAYOUT_METRICS.rankGapLR : LAYOUT_METRICS.rankGapTB);
  const secondaryPitch = secondarySize + (direction === "LR" ? LAYOUT_METRICS.laneGapLR : LAYOUT_METRICS.laneGapTB);

  const secondaryPos = new Map<string, number>();
  // Initialize each layer centered around 0.
  for (const layer of layers) {
    const start = -((layer.length - 1) * secondaryPitch) / 2;
    layer.forEach((id, idx) => secondaryPos.set(id, start + idx * secondaryPitch));
  }

  // Forward pass: align children around parents.
  for (let r = 1; r <= maxRank; r++) {
    const desired = new Map<string, number>();
    for (const id of layers[r]) {
      const parents = incoming.get(id)!;
      if (parents.length > 0) {
        desired.set(id, parents.reduce((sum, p) => sum + secondaryPos.get(p)!, 0) / parents.length);
      } else {
        desired.set(id, secondaryPos.get(id)!);
      }
    }
    const resolved = resolveRankPositions(layers[r], desired, secondaryPitch);
    for (const [id, val] of resolved) secondaryPos.set(id, val);
  }

  // Backward pass: align parents around children.
  for (let r = maxRank - 1; r >= 0; r--) {
    const desired = new Map<string, number>();
    for (const id of layers[r]) {
      const children = outgoing.get(id)!;
      if (children.length > 0) {
        desired.set(id, children.reduce((sum, c) => sum + secondaryPos.get(c)!, 0) / children.length);
      } else {
        desired.set(id, secondaryPos.get(id)!);
      }
    }
    const resolved = resolveRankPositions(layers[r], desired, secondaryPitch);
    for (const [id, val] of resolved) secondaryPos.set(id, val);
  }

  // Normalize secondary coordinates so minimum starts at 0.
  const minSecondary = Math.min(...componentIds.map((id) => secondaryPos.get(id)!));
  const maxSecondary = Math.max(...componentIds.map((id) => secondaryPos.get(id)!));
  const coords = new Map<string, { primary: number; secondary: number; rank: number }>();
  for (const id of componentIds) {
    const r = rank.get(id)!;
    coords.set(id, {
      primary: r * primaryPitch,
      secondary: Math.round(secondaryPos.get(id)! - minSecondary),
      rank: r,
    });
  }

  return {
    coords,
    primarySpan: maxRank * primaryPitch + primarySize,
    secondarySpan: Math.round(maxSecondary - minSecondary) + secondarySize,
  };
}

function hasIntermediateNode(
  source: PositionedNode,
  target: PositionedNode,
  allNodes: Map<string, PositionedNode>,
  axis: "horizontal" | "vertical",
): boolean {
  const minX = Math.min(source.x, target.x);
  const maxX = Math.max(source.x + source.width, target.x + target.width);
  const minY = Math.min(source.y, target.y);
  const maxY = Math.max(source.y + source.height, target.y + target.height);

  for (const candidate of allNodes.values()) {
    if (candidate.id === source.id || candidate.id === target.id) continue;
    if (axis === "vertical") {
      const sameCol =
        candidate.x < Math.max(source.x + source.width, target.x + target.width) &&
        candidate.x + candidate.width > Math.min(source.x, target.x);
      const betweenY = candidate.y + candidate.height > minY + source.height && candidate.y < maxY - target.height;
      if (sameCol && betweenY) return true;
    } else {
      const sameRow =
        candidate.y < Math.max(source.y + source.height, target.y + target.height) &&
        candidate.y + candidate.height > Math.min(source.y, target.y);
      const betweenX = candidate.x + candidate.width > minX + source.width && candidate.x < maxX - target.width;
      if (sameRow && betweenX) return true;
    }
  }
  return false;
}

function chooseRelatedSides(
  source: PositionedNode,
  target: PositionedNode,
  allNodes: Map<string, PositionedNode>,
  direction: LayoutDirection,
): { sourceSide: EdgeSide; targetSide: EdgeSide; arcOffset?: number } {
  const sx = source.x + source.width / 2;
  const sy = source.y + source.height / 2;
  const tx = target.x + target.width / 2;
  const ty = target.y + target.height / 2;
  const dx = tx - sx;
  const dy = ty - sy;

  const sameColumn = Math.abs(dx) < LAYOUT_METRICS.nodeWidth * 0.6;
  const sameRow = Math.abs(dy) < LAYOUT_METRICS.nodeHeight * 0.6;

  if (sameColumn) {
    if (hasIntermediateNode(source, target, allNodes, "vertical")) {
      return { sourceSide: "right", targetSide: "right", arcOffset: 54 };
    }
    return dy >= 0 ? { sourceSide: "bottom", targetSide: "top" } : { sourceSide: "top", targetSide: "bottom" };
  }

  if (sameRow) {
    if (hasIntermediateNode(source, target, allNodes, "horizontal")) {
      return { sourceSide: "top", targetSide: "top", arcOffset: 48 };
    }
    return dx >= 0 ? { sourceSide: "right", targetSide: "left" } : { sourceSide: "left", targetSide: "right" };
  }

  // Diagonal related link: leave via the cross-axis side so it avoids competing
  // with the main hierarchical corridor (`right->left` in LR, `bottom->top` in TB).
  if (direction === "LR") {
    const sourceSide: EdgeSide = dy >= 0 ? "bottom" : "top";
    const targetSide: EdgeSide = dx >= 0 ? "left" : "right";
    return { sourceSide, targetSide };
  }
  const sourceSide: EdgeSide = dx >= 0 ? "right" : "left";
  const targetSide: EdgeSide = dy >= 0 ? "top" : "bottom";
  return { sourceSide, targetSide };
}

/**
 * Deterministic hierarchical DAG auto-layout engine.
 * - `PREREQUISITE` and `PARENT` form the directed hierarchical skeleton.
 * - `RELATED` edges never alter rank/tier placement and are routed cleanly afterwards.
 * - Nodes without hierarchical edges are organized into a non-overlapping grid/lane.
 * - Resilient to legacy cycles, duplicate edges, self-loops, and dangling endpoints.
 */
export function computeAutoLayout(
  rawNodes: readonly LayoutNodeInput[],
  rawEdges: readonly LayoutEdgeInput[],
  direction: LayoutDirection = "LR",
): AutoLayoutResult {
  const nodeById = new Map<string, LayoutNodeInput>();
  for (const node of rawNodes) {
    if (node.id && !nodeById.has(node.id)) {
      nodeById.set(node.id, node);
    }
  }

  const validEdges = rawEdges.filter(
    (edge) =>
      edge.sourceId !== edge.targetId &&
      nodeById.has(edge.sourceId) &&
      nodeById.has(edge.targetId),
  );

  const hierarchicalRaw = validEdges.filter((edge) => isHierarchicalEdge(edge.type));
  const { dagEdges, cyclicEdgeIds } = buildAcyclicHierarchicalEdges(nodeById, hierarchicalRaw);

  const hierarchicalNodeIds = new Set<string>();
  for (const edge of hierarchicalRaw) {
    hierarchicalNodeIds.add(edge.sourceId);
    hierarchicalNodeIds.add(edge.targetId);
  }

  const allNodesSorted = [...nodeById.values()].sort(compareNodeInputs);
  const nonHierarchicalNodes = allNodesSorted.filter((node) => !hierarchicalNodeIds.has(node.id));
  const positioned = new Map<string, PositionedNode>();

  // Partition hierarchical nodes into weakly connected components.
  const undirected = new Map<string, Set<string>>();
  for (const id of hierarchicalNodeIds) undirected.set(id, new Set());
  for (const edge of hierarchicalRaw) {
    undirected.get(edge.sourceId)!.add(edge.targetId);
    undirected.get(edge.targetId)!.add(edge.sourceId);
  }

  const visited = new Set<string>();
  const components: string[][] = [];
  for (const node of allNodesSorted) {
    if (!hierarchicalNodeIds.has(node.id) || visited.has(node.id)) continue;
    const component: string[] = [];
    const queue = [node.id];
    visited.add(node.id);
    while (queue.length > 0) {
      const current = queue.shift()!;
      component.push(current);
      const neighbors = [...undirected.get(current)!].sort((a, b) =>
        compareNodeInputs(nodeById.get(a)!, nodeById.get(b)!),
      );
      for (const next of neighbors) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    component.sort((a, b) => compareNodeInputs(nodeById.get(a)!, nodeById.get(b)!));
    components.push(component);
  }

  // Largest components first, then canonical first node for deterministic order.
  components.sort((a, b) => b.length - a.length || compareNodeInputs(nodeById.get(a[0])!, nodeById.get(b[0])!));

  let secondaryCursor = 0;
  let hierarchyMaxX = 0;
  let hierarchyMaxY = 0;

  for (const component of components) {
    const componentSet = new Set(component);
    const componentDagEdges = dagEdges.filter(
      (edge) => componentSet.has(edge.sourceId) && componentSet.has(edge.targetId),
    );
    const laidOut = layoutComponent(component, componentDagEdges, nodeById, direction);
    for (const [id, point] of laidOut.coords) {
      const x = direction === "LR" ? point.primary : secondaryCursor + point.secondary;
      const y = direction === "LR" ? secondaryCursor + point.secondary : point.primary;
      positioned.set(id, {
        id,
        x,
        y,
        width: LAYOUT_METRICS.nodeWidth,
        height: LAYOUT_METRICS.nodeHeight,
        rank: point.rank,
        isolated: false,
      });
      hierarchyMaxX = Math.max(hierarchyMaxX, x + LAYOUT_METRICS.nodeWidth);
      hierarchyMaxY = Math.max(hierarchyMaxY, y + LAYOUT_METRICS.nodeHeight);
    }
    secondaryCursor += laidOut.secondarySpan + LAYOUT_METRICS.componentGap;
  }

  // Place non-hierarchical / isolated nodes in a neat zero-overlap grid.
  let isolatedArea: IsolatedArea | null = null;
  if (nonHierarchicalNodes.length > 0) {
    const hasHierarchy = hierarchicalNodeIds.size > 0;
    // Order nodes that have RELATED links slightly before fully unlinked ones for cleaner curves.
    const hasRelated = new Set<string>();
    for (const edge of validEdges) {
      if (edge.type === "RELATED") {
        hasRelated.add(edge.sourceId);
        hasRelated.add(edge.targetId);
      }
    }
    const orderedIsolated = [...nonHierarchicalNodes].sort((a, b) => {
      const aRel = hasRelated.has(a.id) ? 0 : 1;
      const bRel = hasRelated.has(b.id) ? 0 : 1;
      return aRel - bRel || compareNodeInputs(a, b);
    });

    const pitchX = LAYOUT_METRICS.nodeWidth + LAYOUT_METRICS.isolatedColGap;
    const pitchY = LAYOUT_METRICS.nodeHeight + LAYOUT_METRICS.isolatedRowGap;
    const maxCols = hasHierarchy
      ? Math.max(2, Math.min(5, Math.floor((Math.max(hierarchyMaxX, 760) + LAYOUT_METRICS.isolatedColGap) / pitchX)))
      : direction === "TB"
      ? Math.min(3, orderedIsolated.length)
      : Math.min(4, orderedIsolated.length);
    const cols = Math.max(1, Math.min(maxCols, orderedIsolated.length));
    const rows = Math.ceil(orderedIsolated.length / cols);

    const originX = hasHierarchy ? LAYOUT_METRICS.isolatedPadX : 0;
    const originY = hasHierarchy ? hierarchyMaxY + LAYOUT_METRICS.isolatedTopGap + LAYOUT_METRICS.isolatedPadTop : 0;

    orderedIsolated.forEach((node, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      positioned.set(node.id, {
        id: node.id,
        x: originX + col * pitchX,
        y: originY + row * pitchY,
        width: LAYOUT_METRICS.nodeWidth,
        height: LAYOUT_METRICS.nodeHeight,
        rank: -1,
        isolated: true,
      });
    });

    if (hasHierarchy) {
      const contentWidth = cols * LAYOUT_METRICS.nodeWidth + (cols - 1) * LAYOUT_METRICS.isolatedColGap;
      const contentHeight = rows * LAYOUT_METRICS.nodeHeight + (rows - 1) * LAYOUT_METRICS.isolatedRowGap;
      isolatedArea = {
        x: 0,
        y: hierarchyMaxY + LAYOUT_METRICS.isolatedTopGap,
        width: contentWidth + LAYOUT_METRICS.isolatedPadX * 2,
        height: contentHeight + LAYOUT_METRICS.isolatedPadTop + LAYOUT_METRICS.isolatedPadBottom,
        nodeIds: orderedIsolated.map((node) => node.id),
      };
    }
  }

  // Compute automatic edge handle sides in canonical deterministic order.
  const routedEdges = new Map<string, RoutedEdge>();
  const canonicalEdges = [...validEdges].sort(
    (a, b) =>
      EDGE_TYPE_ORDER[a.type] - EDGE_TYPE_ORDER[b.type] ||
      compareText(a.sourceId, b.sourceId) ||
      compareText(a.targetId, b.targetId) ||
      compareText(a.id, b.id),
  );
  for (const edge of canonicalEdges) {
    const source = positioned.get(edge.sourceId)!;
    const target = positioned.get(edge.targetId)!;
    const cyclicFallback = cyclicEdgeIds.has(edge.id);

    if (isHierarchicalEdge(edge.type)) {
      if (direction === "LR") {
        const forward = target.x >= source.x;
        routedEdges.set(edge.id, {
          id: edge.id,
          sourceSide: forward ? "right" : "top",
          targetSide: forward ? "left" : "top",
          cyclicFallback,
        });
      } else {
        const forward = target.y >= source.y;
        routedEdges.set(edge.id, {
          id: edge.id,
          sourceSide: forward ? "bottom" : "right",
          targetSide: forward ? "top" : "right",
          cyclicFallback,
        });
      }
    } else {
      const { sourceSide, targetSide, arcOffset } = chooseRelatedSides(source, target, positioned, direction);
      routedEdges.set(edge.id, { id: edge.id, sourceSide, targetSide, cyclicFallback: false, ...(arcOffset ? { arcOffset } : {}) });
    }
  }

  let maxX = isolatedArea ? isolatedArea.x + isolatedArea.width : 0;
  let maxY = isolatedArea ? isolatedArea.y + isolatedArea.height : 0;
  for (const node of positioned.values()) {
    maxX = Math.max(maxX, node.x + node.width);
    maxY = Math.max(maxY, node.y + node.height);
  }

  return {
    direction,
    nodes: positioned,
    edges: routedEdges,
    isolatedArea,
    bounds: { width: maxX, height: maxY },
  };
}
