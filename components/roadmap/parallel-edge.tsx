import { BaseEdge, EdgeLabelRenderer, Position, getBezierPath, useInternalNode, type Edge, type EdgeProps } from "@xyflow/react";
import type { EdgeLabelSlot } from "../../modules/roadmap/edge-labels";
import type { RoadmapEdge } from "../../shared/roadmap";

export type ParallelEdgeData = EdgeLabelSlot & {
  edgeType: RoadmapEdge["type"];
  route: string;
  relation: string;
  shortLabel: string;
  highlighted: boolean;
  dimmed: boolean;
  arcOffset?: number;
};

export type ParallelFlowEdge = Edge<ParallelEdgeData>;

function shiftFromCard(x: number, y: number, position: Position, gap: number): { x: number; y: number } {
  if (position === Position.Left) return { x: x - gap, y };
  if (position === Position.Right) return { x: x + gap, y };
  if (position === Position.Top) return { x, y: y - gap };
  return { x, y: y + gap };
}

function buildSameSideArc(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  side: Position,
  offset: number,
): [string, number, number] {
  if (side === Position.Right) {
    const cx = Math.max(sx, tx) + offset;
    return [`M ${sx} ${sy} C ${cx} ${sy}, ${cx} ${ty}, ${tx} ${ty}`, cx - offset * 0.16, (sy + ty) / 2];
  }
  if (side === Position.Left) {
    const cx = Math.min(sx, tx) - offset;
    return [`M ${sx} ${sy} C ${cx} ${sy}, ${cx} ${ty}, ${tx} ${ty}`, cx + offset * 0.16, (sy + ty) / 2];
  }
  if (side === Position.Top) {
    const cy = Math.min(sy, ty) - offset;
    return [`M ${sx} ${sy} C ${sx} ${cy}, ${tx} ${cy}, ${tx} ${ty}`, (sx + tx) / 2, cy + offset * 0.16];
  }
  const cy = Math.max(sy, ty) + offset;
  return [`M ${sx} ${sy} C ${sx} ${cy}, ${tx} ${cy}, ${tx} ${ty}`, (sx + tx) / 2, cy - offset * 0.16];
}

export function RoadmapEdgeDefs() {
  return (
    <svg className="roadmap-edge-defs" aria-hidden="true">
      <defs>
        {/* PREREQUISITE: crisp filled directional chevron arrowhead */}
        <marker
          id="kakudo-arrow-prereq-default"
          markerWidth="14"
          markerHeight="14"
          viewBox="0 0 14 14"
          refX="12"
          refY="7"
          orient="auto"
          markerUnits="userSpaceOnUse"
        >
          <path d="M 1 1.5 L 13 7 L 1 12.5 L 4 7 Z" fill="#334155" />
        </marker>
        <marker
          id="kakudo-arrow-prereq-highlight"
          markerWidth="15"
          markerHeight="15"
          viewBox="0 0 14 14"
          refX="12"
          refY="7"
          orient="auto"
          markerUnits="userSpaceOnUse"
        >
          <path d="M 1 1.5 L 13 7 L 1 12.5 L 4 7 Z" fill="#0284c7" />
        </marker>
        <marker
          id="kakudo-arrow-prereq-dim"
          markerWidth="14"
          markerHeight="14"
          viewBox="0 0 14 14"
          refX="12"
          refY="7"
          orient="auto"
          markerUnits="userSpaceOnUse"
        >
          <path d="M 1 1.5 L 13 7 L 1 12.5 L 4 7 Z" fill="#cbd5e1" />
        </marker>

        {/* PARENT: hollow white-filled triangle arrowhead in indigo */}
        <marker
          id="kakudo-arrow-parent-default"
          markerWidth="14"
          markerHeight="14"
          viewBox="0 0 14 14"
          refX="12"
          refY="7"
          orient="auto"
          markerUnits="userSpaceOnUse"
        >
          <path d="M 1.5 2 L 12.5 7 L 1.5 12 Z" fill="#ffffff" stroke="#6366f1" strokeWidth="1.9" strokeLinejoin="round" />
        </marker>
        <marker
          id="kakudo-arrow-parent-highlight"
          markerWidth="15"
          markerHeight="15"
          viewBox="0 0 14 14"
          refX="12"
          refY="7"
          orient="auto"
          markerUnits="userSpaceOnUse"
        >
          <path d="M 1.5 2 L 12.5 7 L 1.5 12 Z" fill="#eef2ff" stroke="#4f46e5" strokeWidth="2.1" strokeLinejoin="round" />
        </marker>
        <marker
          id="kakudo-arrow-parent-dim"
          markerWidth="14"
          markerHeight="14"
          viewBox="0 0 14 14"
          refX="12"
          refY="7"
          orient="auto"
          markerUnits="userSpaceOnUse"
        >
          <path d="M 1.5 2 L 12.5 7 L 1.5 12 Z" fill="#ffffff" stroke="#c7d2fe" strokeWidth="1.6" strokeLinejoin="round" />
        </marker>

        {/* RELATED: bidirectional circular endpoint dots (no arrowhead) */}
        <marker
          id="kakudo-dot-related-default"
          markerWidth="10"
          markerHeight="10"
          viewBox="0 0 10 10"
          refX="5"
          refY="5"
          markerUnits="userSpaceOnUse"
        >
          <circle cx="5" cy="5" r="3" fill="#ffffff" stroke="#0d9488" strokeWidth="2" />
        </marker>
        <marker
          id="kakudo-dot-related-highlight"
          markerWidth="10"
          markerHeight="10"
          viewBox="0 0 10 10"
          refX="5"
          refY="5"
          markerUnits="userSpaceOnUse"
        >
          <circle cx="5" cy="5" r="3.4" fill="#0f766e" stroke="#ffffff" strokeWidth="1.5" />
        </marker>
        <marker
          id="kakudo-dot-related-dim"
          markerWidth="10"
          markerHeight="10"
          viewBox="0 0 10 10"
          refX="5"
          refY="5"
          markerUnits="userSpaceOnUse"
        >
          <circle cx="5" cy="5" r="2.6" fill="#ffffff" stroke="#99f6e4" strokeWidth="1.5" />
        </marker>
      </defs>
    </svg>
  );
}

export function ParallelEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  style,
  interactionWidth,
}: EdgeProps<ParallelFlowEdge>) {
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);

  const edgeType = data?.edgeType ?? "PREREQUISITE";
  const isRelated = edgeType === "RELATED";
  const start = shiftFromCard(sourceX, sourceY, sourcePosition, isRelated ? 5 : 2);
  const end = shiftFromCard(targetX, targetY, targetPosition, isRelated ? 5 : 4);

  const [path, midpointX, midpointY] =
    data?.arcOffset && sourcePosition === targetPosition
      ? buildSameSideArc(start.x, start.y, end.x, end.y, sourcePosition, data.arcOffset)
      : getBezierPath({
          sourceX: start.x,
          sourceY: start.y,
          targetX: end.x,
          targetY: end.y,
          sourcePosition,
          targetPosition,
          curvature: isRelated ? 0.34 : 0.26,
        });

  const tone = data?.highlighted ? "highlight" : data?.dimmed ? "dim" : "default";
  const markerEnd =
    edgeType === "PREREQUISITE"
      ? `url(#kakudo-arrow-prereq-${tone})`
      : edgeType === "PARENT"
      ? `url(#kakudo-arrow-parent-${tone})`
      : `url(#kakudo-dot-related-${tone})`;
  const markerStart = isRelated ? `url(#kakudo-dot-related-${tone})` : undefined;

  if (!data) {
    return (
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        markerStart={markerStart}
        style={style}
        interactionWidth={interactionWidth}
      />
    );
  }

  const caption = `${data.route}（${data.relation}）`;
  const isParallel = data.count > 1;

  let labelX = midpointX;
  let labelY = midpointY;
  if (isParallel) {
    const center = (node: typeof sourceNode, axis: "x" | "y") =>
      node ? node.internals.positionAbsolute[axis] + (node.measured[axis === "x" ? "width" : "height"] ?? 0) / 2 : undefined;
    const sx = center(sourceNode, "x");
    const sy = center(sourceNode, "y");
    const tx = center(targetNode, "x");
    const ty = center(targetNode, "y");
    labelX = sx === undefined || tx === undefined ? midpointX : (sx + tx) / 2;
    labelY = (sy === undefined || ty === undefined ? midpointY : (sy + ty) / 2) + data.offset * 44;
  }

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        markerStart={markerStart}
        style={style}
        interactionWidth={interactionWidth}
      />
      <EdgeLabelRenderer>
        {isParallel ? (
          <div
            className={`parallel-edge-label nodrag nopan${data.highlighted ? " is-highlighted" : ""}${data.dimmed ? " is-dimmed" : ""}`}
            data-edge-label={id}
            data-edge-type={edgeType}
            aria-label={caption}
            title={caption}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            <span className="parallel-edge-route">{data.route}</span>
            <span>{data.shortLabel}</span>
          </div>
        ) : (
          <div
            className={`roadmap-edge-label nodrag nopan${data.highlighted ? " is-highlighted" : ""}${data.dimmed ? " is-dimmed" : ""}`}
            data-single-edge-label={id}
            data-edge-type={edgeType}
            aria-label={caption}
            title={caption}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {data.shortLabel}
          </div>
        )}
      </EdgeLabelRenderer>
    </>
  );
}
