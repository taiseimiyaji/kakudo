import { useEffect, useMemo, useRef } from "react";
import {
  Background,
  ConnectionMode,
  Controls,
  Handle,
  Position,
  ReactFlow,
  useReactFlow,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { label } from "../../client/labels";
import { edgeLabelSlots } from "../../modules/roadmap/edge-labels";
import {
  computeAutoLayout,
  computeNextStudyCandidates,
  computeSelectionFocus,
  type LayoutDirection,
} from "../../modules/roadmap/layout";
import { edgeSides, type EdgeSide, type RoadmapDetail, type RoadmapEdge } from "../../shared/roadmap";
import { ParallelEdge, RoadmapEdgeDefs, type ParallelFlowEdge } from "./parallel-edge";

const handlePositions: Record<EdgeSide, Position> = {
  top: Position.Top,
  right: Position.Right,
  bottom: Position.Bottom,
  left: Position.Left,
};

type FocusRole = "none" | "selected" | "upstream" | "downstream" | "related" | "dimmed";

type LearningCardData = {
  title: string;
  status: RoadmapDetail["nodes"][number]["status"];
  stats: RoadmapDetail["nodes"][number]["stats"];
  nextCandidate: boolean;
  focusRole: FocusRole;
  recentlyChanged: boolean;
};

type IsolatedGroupData = {
  label: string;
  count: number;
};

type MapFlowNode = Node<LearningCardData, "learning"> | Node<IsolatedGroupData, "isolatedGroup">;

const focusRoleLabels: Record<Exclude<FocusRole, "none" | "selected" | "dimmed">, string> = {
  upstream: "前提",
  downstream: "後続",
  related: "関連",
};

function edgeShortLabel(type: RoadmapEdge["type"], direction: LayoutDirection): string {
  if (type === "PREREQUISITE") return direction === "TB" ? "前提 ↓ 次" : "前提 → 次";
  if (type === "PARENT") return direction === "TB" ? "親 ↓ 子" : "親 → 子";
  return "関連";
}

function LearningCard({ data }: NodeProps<Node<LearningCardData, "learning">>) {
  const showRole = data.focusRole === "upstream" || data.focusRole === "downstream" || data.focusRole === "related";
  return (
    <div
      className={`learning-card${data.recentlyChanged ? " is-newly-highlighted" : ""}`}
      data-status={data.status}
      data-next-candidate={data.nextCandidate ? "true" : undefined}
      data-focus-role={data.focusRole}
    >
      {edgeSides.map((side) => (
        <Handle
          key={side}
          id={side}
          type="source"
          position={handlePositions[side]}
          isConnectable={false}
          className="auto-handle"
          tabIndex={-1}
          aria-hidden="true"
        />
      ))}
      <div className="learning-card-head">
        <span className="node-status-pill" data-status={data.status}>
          <span className="status-dot" aria-hidden="true" />
          {label(data.status)}
        </span>
        <span className="learning-card-badges">
          {showRole && (
            <span className={`node-role-pill node-role-${data.focusRole}`}>
              {focusRoleLabels[data.focusRole as Exclude<FocusRole, "none" | "selected" | "dimmed">]}
            </span>
          )}
          {!showRole && data.nextCandidate && <span className="node-next-pill">次の候補</span>}
          {data.stats.openFindings > 0 && <span className="node-finding-badge">指摘 {data.stats.openFindings}</span>}
        </span>
      </div>
      <strong title={data.title}>{data.title}</strong>
      <div className="learning-card-meta">
        <small>
          ノート {data.stats.documents} · 資料 {data.stats.sources}
        </small>
        {data.stats.outdatedReviews > 0 && <small className="node-outdated-meta">更新前 {data.stats.outdatedReviews}</small>}
      </div>
    </div>
  );
}

function IsolatedGroupFrame({ data }: NodeProps<Node<IsolatedGroupData, "isolatedGroup">>) {
  return (
    <div className="isolated-area-frame" aria-label={data.label}>
      <span className="isolated-area-label">
        {data.label}（{data.count}）
      </span>
    </div>
  );
}

const nodeTypes = {
  learning: LearningCard,
  isolatedGroup: IsolatedGroupFrame,
};

const edgeRenderers = {
  roadmap: ParallelEdge,
};

function ViewportSync({
  direction,
  fitTrigger,
  focusRequest,
}: {
  direction: LayoutDirection;
  fitTrigger: number;
  focusRequest: { id: string; seq: number } | null;
}) {
  const { fitView, getNode } = useReactFlow();
  const prevDirection = useRef(direction);
  const prevFitTrigger = useRef(fitTrigger);
  const prevFocusSeq = useRef(focusRequest?.seq ?? 0);

  useEffect(() => {
    if (prevDirection.current === direction) return;
    prevDirection.current = direction;
    const frame = requestAnimationFrame(() => {
      void fitView({ padding: 0.18, maxZoom: 1, duration: 220 });
    });
    return () => cancelAnimationFrame(frame);
  }, [direction, fitView]);

  useEffect(() => {
    if (prevFitTrigger.current === fitTrigger) return;
    prevFitTrigger.current = fitTrigger;
    const frame = requestAnimationFrame(() => {
      void fitView({ padding: 0.18, maxZoom: 1, duration: 220 });
    });
    return () => cancelAnimationFrame(frame);
  }, [fitTrigger, fitView]);

  useEffect(() => {
    if (!focusRequest || focusRequest.seq === prevFocusSeq.current) return;
    prevFocusSeq.current = focusRequest.seq;
    const frame = requestAnimationFrame(() => {
      const target = getNode(focusRequest.id);
      if (target) {
        void fitView({ nodes: [{ id: focusRequest.id }], padding: 0.9, maxZoom: 1, duration: 240 });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [focusRequest, fitView, getNode]);

  return null;
}

export function MapCanvas({
  detail,
  direction,
  selected,
  highlightedNodeId,
  busy,
  fitTrigger,
  focusRequest,
  onSelect,
  onFocusSelected,
  onRequestFirstTopic,
}: {
  detail: RoadmapDetail;
  direction: LayoutDirection;
  selected?: string;
  highlightedNodeId?: string;
  busy: boolean;
  fitTrigger: number;
  focusRequest: { id: string; seq: number } | null;
  onSelect: (id: string | undefined) => void;
  onFocusSelected: (id: string) => void;
  onRequestFirstTopic: () => void;
}) {
  const layout = useMemo(
    () => computeAutoLayout(detail.nodes, detail.edges, direction),
    [detail.nodes, detail.edges, direction],
  );
  const nextCandidates = useMemo(
    () => computeNextStudyCandidates(detail.nodes, detail.edges),
    [detail.nodes, detail.edges],
  );
  const focus = useMemo(
    () => computeSelectionFocus(selected, detail.nodes, detail.edges),
    [selected, detail.nodes, detail.edges],
  );

  const nodes = useMemo<MapFlowNode[]>(() => {
    const items: MapFlowNode[] = [];
    if (layout.isolatedArea) {
      items.push({
        id: "__isolated-area__",
        type: "isolatedGroup",
        position: { x: layout.isolatedArea.x, y: layout.isolatedArea.y },
        data: { label: "未整理・独立トピック", count: layout.isolatedArea.nodeIds.length },
        style: { width: layout.isolatedArea.width, height: layout.isolatedArea.height, pointerEvents: "none" },
        draggable: false,
        selectable: false,
        focusable: false,
        connectable: false,
        zIndex: -1,
      });
    }

    for (const node of detail.nodes) {
      const pos = layout.nodes.get(node.id);
      if (!pos) continue;
      let focusRole: FocusRole = "none";
      if (focus) {
        if (node.id === focus.selectedId) focusRole = "selected";
        else if (focus.upstreamIds.has(node.id)) focusRole = "upstream";
        else if (focus.downstreamIds.has(node.id)) focusRole = "downstream";
        else if (focus.relatedIds.has(node.id)) focusRole = "related";
        else focusRole = "dimmed";
      }

      items.push({
        id: node.id,
        type: "learning",
        position: { x: pos.x, y: pos.y },
        selected: node.id === selected,
        draggable: false,
        connectable: false,
        data: {
          title: node.title,
          status: node.status,
          stats: node.stats,
          nextCandidate: nextCandidates.has(node.id),
          focusRole,
          recentlyChanged: node.id === highlightedNodeId,
        },
      });
    }
    return items;
  }, [detail.nodes, focus, highlightedNodeId, layout, nextCandidates, selected]);

  const edges = useMemo<ParallelFlowEdge[]>(() => {
    const slots = edgeLabelSlots(detail.edges);
    const titles = new Map(detail.nodes.map((node) => [node.id, node.title]));
    return detail.edges.map((edge) => {
      const routed = layout.edges.get(edge.id);
      const slot = slots.get(edge.id)!;
      const relation = label(edge.type);
      const shortLabel = edgeShortLabel(edge.type, direction);
      const isRelated = edge.type === "RELATED";
      const sourceTitle = titles.get(edge.sourceId) ?? "";
      const targetTitle = titles.get(edge.targetId) ?? "";
      const route = isRelated ? `${sourceTitle} ↔ ${targetTitle}` : `${sourceTitle} → ${targetTitle}`;
      const highlighted = focus ? focus.highlightedEdgeIds.has(edge.id) : false;
      const dimmed = focus ? !highlighted : false;

      const stroke =
        edge.type === "PREREQUISITE"
          ? highlighted
            ? "#0284c7"
            : dimmed
            ? "#cbd5e1"
            : "#334155"
          : edge.type === "PARENT"
          ? highlighted
            ? "#4f46e5"
            : dimmed
            ? "#c7d2fe"
            : "#6366f1"
          : highlighted
          ? "#0f766e"
          : dimmed
          ? "#99f6e4"
          : "#0d9488";

      const strokeWidth = highlighted ? 2.8 : edge.type === "PREREQUISITE" ? 2.2 : edge.type === "PARENT" ? 2 : 1.9;
      const opacity = dimmed ? 0.22 : isRelated && !highlighted ? 0.8 : 1;

      const classNames = [
        slot.count > 1 ? "parallel-connection" : "",
        isRelated ? "edge-related" : edge.type === "PARENT" ? "edge-parent" : "edge-prerequisite",
        highlighted ? "edge-highlighted" : "",
        dimmed ? "edge-dimmed" : "",
      ]
        .filter(Boolean)
        .join(" ");

      return {
        id: edge.id,
        source: edge.sourceId,
        target: edge.targetId,
        sourceHandle: routed?.sourceSide ?? (direction === "LR" ? "right" : "bottom"),
        targetHandle: routed?.targetSide ?? (direction === "LR" ? "left" : "top"),
        type: "roadmap",
        className: classNames || undefined,
        data: {
          ...slot,
          edgeType: edge.type,
          route,
          relation,
          shortLabel,
          highlighted,
          dimmed,
          arcOffset: routed?.arcOffset,
        },
        ariaLabel: `${route}（${relation}）`,
        selectable: false,
        focusable: false,
        zIndex: highlighted ? 10 : isRelated ? 1 : 3,
        style: {
          stroke,
          strokeWidth,
          opacity,
          ...(isRelated ? { strokeDasharray: "6 5", strokeLinecap: "round" } : {}),
        },
      };
    });
  }, [detail.edges, detail.nodes, direction, focus, layout.edges]);

  const selectedNode = selected ? detail.nodes.find((node) => node.id === selected) : undefined;

  return (
    <div
      className="flow-canvas"
      data-layout-direction={direction}
      aria-label="学習マップ"
      onKeyDownCapture={(event) => {
        const target = event.target;
        if (!(target instanceof HTMLElement) || !target.classList.contains("react-flow__node")) return;
        if (!["Enter", " ", "Escape"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        if (!busy) onSelect(event.key === "Escape" ? undefined : target.dataset.id);
      }}
    >
      <RoadmapEdgeDefs />

      {focus && selectedNode && (
        <div className="canvas-focus-bar" role="status" aria-live="polite">
          <span className="canvas-focus-summary">
            <strong>{selectedNode.title}</strong>
            <span className="canvas-focus-counts">
              前提 {focus.upstreamIds.size} · 後続 {focus.downstreamIds.size} · 関連 {focus.relatedIds.size}
            </span>
          </span>
          <span className="canvas-focus-actions">
            <button type="button" className="secondary compact-btn" onClick={() => onFocusSelected(selectedNode.id)}>
              選択中を表示
            </button>
            <button type="button" className="secondary compact-btn" disabled={busy} onClick={() => onSelect(undefined)}>
              選択解除
            </button>
          </span>
        </div>
      )}

      {detail.nodes.length === 0 && (
        <div className="canvas-empty-overlay">
          <div className="canvas-empty-card">
            <h2>最初のトピックを追加して学習マップを作る</h2>
            <p>
              上の入力欄にトピック名を入れて Enter を押すだけで登録できます。前提や関連をつなぐと、配置は自動で整列されます。
            </p>
            <button type="button" onClick={onRequestFirstTopic}>
              最初のトピックを入力する
            </button>
          </div>
        </div>
      )}

      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeRenderers}
        connectionMode={ConnectionMode.Loose}
        nodesDraggable={false}
        nodesConnectable={false}
        edgesFocusable={false}
        elementsSelectable={true}
        deleteKeyCode={null}
        onNodeClick={(_event, clicked) => {
          if (clicked.type === "learning") onSelect(clicked.id);
        }}
        onPaneClick={() => {
          if (selected) onSelect(undefined);
        }}
        fitView
        fitViewOptions={{ padding: 0.18, maxZoom: 1 }}
        minZoom={0.2}
        maxZoom={2}
        ariaLabelConfig={{
          "controls.ariaLabel": "マップの表示操作",
          "controls.zoomIn.ariaLabel": "拡大",
          "controls.zoomOut.ariaLabel": "縮小",
          "controls.fitView.ariaLabel": "全体を表示",
          "controls.interactive.ariaLabel": "操作を切り替え",
          "node.a11yDescription.default": "Enterで項目を選択できます。Escapeで選択を解除します。",
          "node.a11yDescription.keyboardDisabled": "Enterで項目を選択できます。Escapeで選択を解除します。",
          "edge.a11yDescription.default": "トピック間の関係を示しています。",
          "handle.ariaLabel": "自動接続点",
        }}
      >
        <Background color="#cbd5e1" gap={20} size={1.25} />
        <Controls showInteractive={false} />
        <ViewportSync direction={direction} fitTrigger={fitTrigger} focusRequest={focusRequest} />
      </ReactFlow>

      <div className="canvas-footer-strip">
        <div className="canvas-edge-legend" role="group" aria-label="関係の凡例">
          <span className="edge-legend-item">
            <svg width="26" height="12" viewBox="0 0 26 12" aria-hidden="true">
              <line x1="1" y1="6" x2="18" y2="6" stroke="#334155" strokeWidth="2.2" />
              <path d="M 15 1.5 L 25 6 L 15 10.5 L 17.5 6 Z" fill="#334155" />
            </svg>
            <span>前提 → 次</span>
          </span>
          <span className="edge-legend-item">
            <svg width="26" height="12" viewBox="0 0 26 12" aria-hidden="true">
              <line x1="1" y1="6" x2="16" y2="6" stroke="#6366f1" strokeWidth="2" />
              <path d="M 15 2 L 24 6 L 15 10 Z" fill="#ffffff" stroke="#6366f1" strokeWidth="1.8" strokeLinejoin="round" />
            </svg>
            <span>親 → 子</span>
          </span>
          <span className="edge-legend-item">
            <svg width="26" height="12" viewBox="0 0 26 12" aria-hidden="true">
              <line x1="5" y1="6" x2="21" y2="6" stroke="#0d9488" strokeWidth="2" strokeDasharray="4 3" />
              <circle cx="4" cy="6" r="2.6" fill="#ffffff" stroke="#0d9488" strokeWidth="1.8" />
              <circle cx="22" cy="6" r="2.6" fill="#ffffff" stroke="#0d9488" strokeWidth="1.8" />
            </svg>
            <span>関連</span>
          </span>
        </div>
        {nextCandidates.size > 0 && (
          <span className="canvas-legend" aria-label="次の学習候補の件数">
            <span className="legend-dot" aria-hidden="true" />
            次の候補 {nextCandidates.size}件
          </span>
        )}
      </div>
    </div>
  );
}
