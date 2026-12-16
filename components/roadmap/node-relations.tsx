import { useMemo, useState } from "react";
import { label } from "../../client/labels";
import { isHierarchicalEdge, wouldCreateHierarchicalCycle } from "../../modules/roadmap/layout";
import type { LearningNode, RoadmapDetail, RoadmapEdge } from "../../shared/roadmap";

type AddMode = "none" | "prereq" | "next" | "related";
type HierarchicalType = "PREREQUISITE" | "PARENT";

export function NodeRelations({
  node,
  detail,
  busy,
  onSelectNode,
  onAddEdge,
  onDeleteEdge,
}: {
  node: LearningNode;
  detail: RoadmapDetail;
  busy: boolean;
  onSelectNode: (id: string) => void;
  onAddEdge: (sourceId: string, targetId: string, type: RoadmapEdge["type"]) => Promise<boolean>;
  onDeleteEdge: (id: string) => Promise<boolean>;
}) {
  const [mode, setMode] = useState<AddMode>("none");
  const [hierarchicalType, setHierarchicalType] = useState<HierarchicalType>("PREREQUISITE");
  const [query, setQuery] = useState("");

  const nodeById = useMemo(() => new Map(detail.nodes.map((item) => [item.id, item])), [detail.nodes]);

  const incoming = useMemo(
    () =>
      detail.edges
        .filter((edge) => edge.targetId === node.id && isHierarchicalEdge(edge.type))
        .map((edge) => ({ edge, other: nodeById.get(edge.sourceId) }))
        .filter((item): item is { edge: RoadmapEdge; other: LearningNode } => !!item.other),
    [detail.edges, node.id, nodeById],
  );

  const outgoing = useMemo(
    () =>
      detail.edges
        .filter((edge) => edge.sourceId === node.id && isHierarchicalEdge(edge.type))
        .map((edge) => ({ edge, other: nodeById.get(edge.targetId) }))
        .filter((item): item is { edge: RoadmapEdge; other: LearningNode } => !!item.other),
    [detail.edges, node.id, nodeById],
  );

  const related = useMemo(
    () =>
      detail.edges
        .filter((edge) => edge.type === "RELATED" && (edge.sourceId === node.id || edge.targetId === node.id))
        .map((edge) => ({
          edge,
          other: nodeById.get(edge.sourceId === node.id ? edge.targetId : edge.sourceId),
        }))
        .filter((item): item is { edge: RoadmapEdge; other: LearningNode } => !!item.other),
    [detail.edges, node.id, nodeById],
  );

  const candidates = useMemo(() => {
    if (mode === "none") return [];
    const normalizedQuery = query.trim().toLowerCase();
    const activeType: RoadmapEdge["type"] = mode === "related" ? "RELATED" : hierarchicalType;

    return detail.nodes
      .filter((candidate) => {
        if (candidate.id === node.id) return false;
        if (normalizedQuery && !candidate.title.toLowerCase().includes(normalizedQuery)) return false;

        if (mode === "related") {
          const alreadyRelated = detail.edges.some(
            (edge) =>
              edge.type === "RELATED" &&
              ((edge.sourceId === node.id && edge.targetId === candidate.id) ||
                (edge.sourceId === candidate.id && edge.targetId === node.id)),
          );
          return !alreadyRelated;
        }

        const sourceId = mode === "prereq" ? candidate.id : node.id;
        const targetId = mode === "prereq" ? node.id : candidate.id;
        const duplicate = detail.edges.some(
          (edge) => edge.sourceId === sourceId && edge.targetId === targetId && edge.type === activeType,
        );
        if (duplicate) return false;
        return !wouldCreateHierarchicalCycle(detail.edges, sourceId, targetId);
      })
      .sort((a, b) => a.title.localeCompare(b.title, "ja") || a.id.localeCompare(b.id));
  }, [detail.edges, detail.nodes, hierarchicalType, mode, node.id, query]);

  function openMode(next: Exclude<AddMode, "none">) {
    if (mode === next) {
      setMode("none");
      setQuery("");
    } else {
      setMode(next);
      setQuery("");
    }
  }

  async function pickCandidate(candidateId: string) {
    if (busy || mode === "none") return;
    const type: RoadmapEdge["type"] = mode === "related" ? "RELATED" : hierarchicalType;
    const sourceId = mode === "prereq" ? candidateId : node.id;
    const targetId = mode === "prereq" ? node.id : candidateId;
    const ok = await onAddEdge(sourceId, targetId, type);
    if (ok) {
      setQuery("");
      setMode("none");
    }
  }

  return (
    <section className="node-relations" aria-label="トピックの関係">
      <div className="node-relations-head">
        <h2>トピックの関係</h2>
        <span className="count-badge">{incoming.length + outgoing.length + related.length}</span>
      </div>

      <div className="relation-actions" role="group" aria-label="関係を追加">
        <button
          type="button"
          className="secondary compact-btn"
          aria-expanded={mode === "prereq"}
          disabled={busy || detail.nodes.length < 2}
          onClick={() => openMode("prereq")}
        >
          + 前提を追加
        </button>
        <button
          type="button"
          className="secondary compact-btn"
          aria-expanded={mode === "next"}
          disabled={busy || detail.nodes.length < 2}
          onClick={() => openMode("next")}
        >
          + 次のトピックを追加
        </button>
        <button
          type="button"
          className="secondary compact-btn"
          aria-expanded={mode === "related"}
          disabled={busy || detail.nodes.length < 2}
          onClick={() => openMode("related")}
        >
          + 関連を追加
        </button>
      </div>

      {mode !== "none" && (
        <div className="relation-picker" role="region" aria-label="追加するトピックを選択">
          <div className="relation-picker-head">
            <span className="relation-picker-title">
              {mode === "prereq"
                ? `「${node.title}」の前に学ぶトピック`
                : mode === "next"
                ? `「${node.title}」の次に学ぶトピック`
                : `「${node.title}」と関連づけるトピック`}
            </span>
            <button type="button" className="secondary compact-btn" onClick={() => { setMode("none"); setQuery(""); }}>
              閉じる
            </button>
          </div>
          {mode !== "related" && (
            <label className="relation-type-field">
              関係の種類
              <select
                value={hierarchicalType}
                disabled={busy}
                onChange={(event) => setHierarchicalType(event.target.value as HierarchicalType)}
              >
                <option value="PREREQUISITE">先に学ぶ（前提）</option>
                <option value="PARENT">親子関係</option>
              </select>
            </label>
          )}
          <input
            type="search"
            className="relation-search"
            aria-label="追加するトピックを絞り込み"
            placeholder="トピック名で絞り込み…"
            value={query}
            disabled={busy}
            onChange={(event) => setQuery(event.target.value)}
          />
          {candidates.length > 0 ? (
            <ul className="relation-candidate-list">
              {candidates.map((candidate) => (
                <li key={candidate.id}>
                  <button
                    type="button"
                    className="relation-candidate-btn"
                    disabled={busy}
                    onClick={() => { void pickCandidate(candidate.id); }}
                  >
                    <span className="relation-candidate-title">{candidate.title}</span>
                    <span className="relation-candidate-add">追加</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="relation-empty-note">
              追加できる候補がありません（接続済みや循環参照になる項目は除外されます）。
            </p>
          )}
        </div>
      )}

      <div className="relation-groups">
        <RelationGroup
          title="前提（先に学ぶ）"
          emptyText="前提トピックなし"
          items={incoming}
          busy={busy}
          onSelectNode={onSelectNode}
          onDeleteEdge={onDeleteEdge}
        />
        <RelationGroup
          title="次のトピック（後続）"
          emptyText="後続トピックなし"
          items={outgoing}
          busy={busy}
          onSelectNode={onSelectNode}
          onDeleteEdge={onDeleteEdge}
        />
        <RelationGroup
          title="関連トピック"
          emptyText="関連トピックなし"
          items={related}
          busy={busy}
          onSelectNode={onSelectNode}
          onDeleteEdge={onDeleteEdge}
        />
      </div>
    </section>
  );
}

function RelationGroup({
  title,
  emptyText,
  items,
  busy,
  onSelectNode,
  onDeleteEdge,
}: {
  title: string;
  emptyText: string;
  items: { edge: RoadmapEdge; other: LearningNode }[];
  busy: boolean;
  onSelectNode: (id: string) => void;
  onDeleteEdge: (id: string) => Promise<boolean>;
}) {
  return (
    <div className="relation-group">
      <h3>{title}</h3>
      {items.length > 0 ? (
        <ul className="relation-chip-list">
          {items.map(({ edge, other }) => (
            <li key={edge.id} className="relation-chip">
              <button
                type="button"
                className="relation-chip-jump"
                disabled={busy}
                onClick={() => onSelectNode(other.id)}
              >
                <span className="relation-chip-title">{other.title}</span>
                <span className="pill pill-muted relation-chip-type">{label(edge.type)}</span>
              </button>
              <button
                type="button"
                className="relation-chip-remove"
                aria-label={`${other.title} との${label(edge.type)}を解除`}
                title="関係を解除"
                disabled={busy}
                onClick={() => { void onDeleteEdge(edge.id); }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="relation-none">{emptyText}</p>
      )}
    </div>
  );
}
