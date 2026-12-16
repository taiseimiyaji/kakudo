import { BaseEdge, EdgeLabelRenderer, getBezierPath, useInternalNode, type Edge, type EdgeProps } from "@xyflow/react";
import type { EdgeLabelSlot } from "../../modules/roadmap/edge-labels";

export type ParallelEdgeData = EdgeLabelSlot & {
  route: string;
  relation: string;
  highlighted: boolean;
  dimmed: boolean;
};
export type ParallelFlowEdge = Edge<ParallelEdgeData>;

export function ParallelEdge({
  id,
  source,
  target,
  data,
  markerEnd,
  markerStart,
  style,
  interactionWidth,
  ...position
}: EdgeProps<ParallelFlowEdge>) {
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);
  const [path, midpointX, midpointY] = getBezierPath(position);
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
  const center = (node: typeof sourceNode, axis: "x" | "y") =>
    node ? node.internals.positionAbsolute[axis] + (node.measured[axis === "x" ? "width" : "height"] ?? 0) / 2 : undefined;
  const sx = center(sourceNode, "x");
  const sy = center(sourceNode, "y");
  const tx = center(targetNode, "x");
  const ty = center(targetNode, "y");
  const x = sx === undefined || tx === undefined ? midpointX : (sx + tx) / 2;
  const y = (sy === undefined || ty === undefined ? midpointY : (sy + ty) / 2) + data.offset * 44;
  const caption = `${data.route}（${data.relation}）`;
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
        <div
          className={`parallel-edge-label nodrag nopan${data.highlighted ? " is-highlighted" : ""}${data.dimmed ? " is-dimmed" : ""}`}
          data-edge-label={id}
          aria-label={caption}
          title={caption}
          style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
        >
          <span className="parallel-edge-route">{data.route}</span>
          <span>{data.relation}</span>
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
