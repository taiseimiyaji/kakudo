import { WorkspaceShell } from "../../components/navigation/workspace-shell";
import { Feedback } from "../../components/common/feedback";
import { ResourcePanel } from "../../components/resources/resource-panel";
import { NodeDocuments } from "../../components/editor/node-documents";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useBlocker, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { z } from "zod";
import { request, UnknownMutationOutcome } from "../api";
import { requestCreation } from "../creation-request";
import { useCreationRecovery } from "../hooks/use-creation-recovery";
import { CreationRecovery } from "../../components/common/creation-recovery";
import { roadmapDetailSchema, roadmapSchema, nodePatch, type RoadmapDetail, type Roadmap, type RoadmapEdge } from "../../shared/roadmap";
import { MapCanvas } from "../../components/roadmap/map-canvas";
import { useFormDraft } from "../hooks/use-form-draft";
import { NodeDetails, nodeFormValues } from "../../components/roadmap/node-details";
import { NodeRelations } from "../../components/roadmap/node-relations";
import { requestGraphSave, readGraphSave, type GraphSaveTarget, type GraphSaveCurrent, type GraphSaveOutcome } from "../graph-save";
import { useGraphSaveRecovery } from "../hooks/use-graph-save-recovery";
import { GraphSaveRecovery } from "../../components/roadmap/graph-save-recovery";
import type { LayoutDirection } from "../../modules/roadmap/layout";

function initialLayoutDirection(): LayoutDirection {
  return typeof window !== "undefined" && window.innerWidth < 768 ? "TB" : "LR";
}

export default function RoadmapPage() {
  const { workspaceId, roadmapId } = useParams({ strict: false });
  const { nodeId } = useSearch({ strict: false });
  return <RoadmapSession key={`${workspaceId}:${roadmapId}:${nodeId ?? ""}`} />;
}

function RoadmapSession() {
  const { workspaceId = "default", roadmapId } = useParams({ strict: false });
  const navigate = useNavigate();
  const scope = `?workspaceId=${encodeURIComponent(workspaceId)}`;
  const [maps, setMaps] = useState<Roadmap[]>([]);
  const [detail, setDetail] = useState<RoadmapDetail | null>(null);
  const { nodeId } = useSearch({ strict: false });
  const switcherRef = useRef<HTMLDetailsElement>(null);
  const quickAddInputRef = useRef<HTMLInputElement>(null);
  const [activeTool, setActiveTool] = useState<"none" | "settings" | "new-map">("none");
  const [direction, setDirection] = useState<LayoutDirection>(initialLayoutDirection);
  const [fitTrigger, setFitTrigger] = useState(0);
  const [focusRequest, setFocusRequest] = useState<{ id: string; seq: number } | null>(null);
  const [highlightedNodeId, setHighlightedNodeId] = useState<string | undefined>();
  const highlightTimer = useRef<number | undefined>(undefined);
  const [selected, setSelected] = useState<string | undefined>(nodeId);
  const [mapStatus, setMapStatus] = useState("");
  const [error, setError] = useState("");
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const retryDisplay = useRef<(() => Promise<void>) | null>(null);
  const [resourceProtected, setResourceProtected] = useState(false);
  const [creationProtected, setCreationProtected] = useState(false);
  const creationProtectedRef = useRef(false);
  useLayoutEffect(() => { creationProtectedRef.current = creationProtected; }, [creationProtected]);
  const mapRecovery = useCreationRecovery(workspaceId);
  const nodeRecovery = useCreationRecovery(JSON.stringify([workspaceId, roadmapId]));
  const [newNodeTitle, setNewNodeTitle] = useState("");
  const [quickRelation, setQuickRelation] = useState("");
  const nodeCreationPending = useRef(false);
  const nodeCreationReadPending = useRef(false);
  const saveRecovery = useGraphSaveRecovery(workspaceId, roadmapId);
  const graphSavePending = useRef(false);
  const resourceProtectedRef = useRef(false);
  useLayoutEffect(() => { resourceProtectedRef.current = resourceProtected; }, [resourceProtected]);
  const mounted = useRef(true);
  const mapCreationPending = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (highlightTimer.current !== undefined) window.clearTimeout(highlightTimer.current);
    };
  }, []);
  const refreshVersion = useRef(0);

  function flashHighlight(id: string) {
    setHighlightedNodeId(id);
    if (highlightTimer.current !== undefined) window.clearTimeout(highlightTimer.current);
    highlightTimer.current = window.setTimeout(() => {
      if (mounted.current) setHighlightedNodeId(undefined);
    }, 2200);
  }

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const list = z.object({ roadmaps: z.array(roadmapSchema) }).parse(await request(`/roadmaps${scope}`));
        const result = roadmapId ? roadmapDetailSchema.parse(await request(`/roadmaps/${encodeURIComponent(roadmapId)}${scope}`)) : null;
        if (active) {
          setMaps(list.roadmaps);
          setDetail(result);
        }
      } catch (e) {
        if (active) setError((e as Error).message);
      }
    }
    void load();
    return () => { active = false; };
  }, [scope, roadmapId]);

  async function act(work: (markCommitted: () => void) => Promise<void>, recoverAfterCommit?: () => Promise<void>) {
    setBusy(true);
    setError("");
    setRefreshFailed(false);
    retryDisplay.current = null;
    let committed = false;
    try {
      await work(() => { committed = true; });
      return true;
    } catch (e) {
      if (!mounted.current) return false;
      if (committed) {
        const recover = recoverAfterCommit ?? (roadmapId ? refresh : null);
        if (recover) {
          try {
            await recover();
            setError("");
            return true;
          } catch {
            /* The write is confirmed; only the view refresh failed. */
          }
        }
        setError("変更は保存されましたが、最新の表示を取得できませんでした。再取得してください。");
        retryDisplay.current = recover;
        setRefreshFailed(!!recover);
        return true;
      }
      if (e instanceof UnknownMutationOutcome) {
        setError("");
        return false;
      }
      setError((e as Error).message);
      setDetail((current) => (current ? { ...current } : current));
      if (roadmapId) {
        try {
          await refresh();
        } catch {
          setError(`${(e as Error).message} サーバーの最新状態を確認できません。接続を確認して再読み込みしてください。`);
        }
      }
      return false;
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function createMap(form: HTMLFormElement) {
    if (mapCreationPending.current || busy || mapRecovery.blocked) return;
    const title = String(new FormData(form).get("title"));
    mapCreationPending.current = true;
    let createdId: string | undefined;
    try {
      await act(
        async (markCommitted) => {
          const { roadmap } = await requestCreation(
            `/roadmaps${scope}`,
            { title },
            z.object({ roadmap: roadmapSchema }).refine(({ roadmap }) => roadmap.workspaceId === workspaceId && roadmap.title === title.trim()),
          ).catch((e) => {
            if (mounted.current && e instanceof UnknownMutationOutcome) mapRecovery.unknown(title);
            throw e;
          });
          createdId = roadmap.id;
          markCommitted();
          if (!mounted.current) return;
          setMaps((current) => [...current, roadmap]);
          form.reset();
          await navigate({ to: "/workspaces/$workspaceId/roadmaps/$roadmapId", params: { workspaceId, roadmapId: roadmap.id } });
        },
        async () => {
          if (createdId) await navigate({ to: "/workspaces/$workspaceId/roadmaps/$roadmapId", params: { workspaceId, roadmapId: createdId } });
        },
      );
    } finally {
      mapCreationPending.current = false;
    }
  }

  async function createNode() {
    if (nodeCreationPending.current || busy || nodeRecovery.blocked || !roadmapId || !detail) return;
    const title = newNodeTitle;
    const relationChoice = quickRelation;
    const wasEmpty = detail.nodes.length === 0;
    const preserveViewport = saveRecovery.blocked || nodeRecovery.blocked || mapDraft.dirty || nodeDraft.dirty;
    nodeCreationPending.current = true;
    let edgeError = "";
    try {
      await act(async (markCommitted) => {
        const { node: created } = await requestCreation(
          `/nodes${scope}`,
          { roadmapId, title },
          z.object({ node: z.object({ id: z.string().min(1), roadmapId: z.literal(roadmapId), title: z.literal(title.trim()) }) }),
        ).catch((e) => {
          if (mounted.current && e instanceof UnknownMutationOutcome) nodeRecovery.unknown(title);
          throw e;
        });
        markCommitted();
        if (!mounted.current) return;
        // Only acknowledge the submitted input; a later human input is a new draft.
        setNewNodeTitle((current) => (current === title ? "" : current));
        if (relationChoice) {
          const sep = relationChoice.indexOf(":");
          const relType = relationChoice.slice(0, sep) as "PREREQUISITE" | "PARENT";
          const sourceId = relationChoice.slice(sep + 1);
          if ((relType === "PREREQUISITE" || relType === "PARENT") && sourceId) {
            try {
              await request(`/edges${scope}`, "POST", { roadmapId, sourceId, targetId: created.id, type: relType });
              setQuickRelation((current) => (current === relationChoice ? "" : current));
            } catch (err) {
              edgeError = `トピックは追加されましたが、関係の設定に失敗しました: ${(err as Error).message}`;
            }
          }
        }
        await refresh();
        if (!mounted.current) return;
        flashHighlight(created.id);
        if (!nodeDraft.dirty && !resourceProtectedRef.current && !creationProtectedRef.current) {
          setSelected(created.id);
        }
        if (wasEmpty && !preserveViewport) {
          setFitTrigger((value) => value + 1);
        }
      });
      if (mounted.current && edgeError) setError(edgeError);
    } finally {
      nodeCreationPending.current = false;
    }
  }

  async function readCreatedNodes() {
    if (nodeCreationReadPending.current || !roadmapId) return;
    nodeCreationReadPending.current = true;
    try {
      await nodeRecovery.read(async () => {
        const version = ++refreshVersion.current;
        const result = roadmapDetailSchema.parse(await request(`/roadmaps/${encodeURIComponent(roadmapId)}${scope}`));
        if (!mounted.current || version !== refreshVersion.current || result.roadmap.id !== roadmapId || result.roadmap.workspaceId !== workspaceId) {
          throw new Error("Creation context changed");
        }
        setDetail(result);
        mapDraft.reconcile({ title: result.roadmap.title, description: result.roadmap.description });
        const refreshedNode = result.nodes.find((item) => item.id === selected);
        if (refreshedNode) nodeDraft.reconcile(nodeFormValues(refreshedNode));
        return result.nodes;
      });
    } finally {
      nodeCreationReadPending.current = false;
    }
  }

  async function saveGraph(target: GraphSaveTarget, acknowledge: (result: GraphSaveCurrent) => void): Promise<GraphSaveOutcome> {
    if (graphSavePending.current || busy || saveRecovery.blocked) return "unknown";
    graphSavePending.current = true;
    let uncertain = false;
    try {
      const saved = await act(async (markCommitted) => {
        const result = await requestGraphSave(target).catch((err) => {
          if (mounted.current && err instanceof UnknownMutationOutcome) {
            uncertain = true;
            (target.kind === "map" ? mapDraft : nodeDraft).retainEdits();
            saveRecovery.unknown(target);
          }
          throw err;
        });
        markCommitted();
        if (!mounted.current) return;
        acknowledge(result);
        await refresh();
      });
      return uncertain ? "unknown" : saved;
    } finally {
      graphSavePending.current = false;
    }
  }

  function saveMap(): Promise<GraphSaveOutcome> {
    if (!roadmapId || !detail) return Promise.resolve(false);
    const submitted = mapDraft.values;
    return saveGraph(
      { kind: "map", workspaceId, mapId: roadmapId, name: detail.roadmap.title, input: submitted },
      (result) => {
        if (result.kind === "map") mapDraft.acknowledge({ title: result.saved.title, description: result.saved.description }, submitted);
      },
    );
  }

  function saveNode(data: z.infer<typeof nodePatch>): Promise<GraphSaveOutcome> {
    if (!roadmapId || !node) return Promise.resolve(false);
    const submitted = nodeDraft.values;
    return saveGraph(
      { kind: "node", workspaceId, mapId: roadmapId, nodeId: node.id, name: node.title, input: data },
      (result) => {
        if (result.kind === "node") nodeDraft.acknowledge(nodeFormValues({ ...result.saved, stats: node.stats }), submitted);
      },
    );
  }

  async function readSavedGraph() {
    await saveRecovery.read(async (target) => {
      const version = ++refreshVersion.current;
      const result = await readGraphSave(target);
      if (!mounted.current || version !== refreshVersion.current) throw new Error("Save context changed");
      return result;
    });
  }

  async function refresh() {
    const version = ++refreshVersion.current;
    const [payload, listPayload] = await Promise.all([
      request(`/roadmaps/${encodeURIComponent(roadmapId!)}${scope}`),
      request(`/roadmaps${scope}`),
    ]);
    const result = roadmapDetailSchema.parse(payload);
    const list = z.object({ roadmaps: z.array(roadmapSchema) }).parse(listPayload);
    if (version !== refreshVersion.current) return;
    setDetail(result);
    setMaps(list.roadmaps);
    mapDraft.reconcile({ title: result.roadmap.title, description: result.roadmap.description });
    const refreshedNode = result.nodes.find((item) => item.id === selected);
    if (refreshedNode) nodeDraft.reconcile(nodeFormValues(refreshedNode));
  }

  async function addEdge(sourceId: string, targetId: string, type: RoadmapEdge["type"]) {
    if (!roadmapId) return false;
    return act(async (markCommitted) => {
      await request(`/edges${scope}`, "POST", { roadmapId, sourceId, targetId, type });
      markCommitted();
      await refresh();
      if (mounted.current && selected) flashHighlight(selected);
    });
  }

  async function deleteEdge(id: string) {
    return act(async (markCommitted) => {
      await request(`/edges/${id}${scope}`, "DELETE");
      markCommitted();
      await refresh();
    });
  }

  const node = detail && detail.roadmap.id === roadmapId ? detail.nodes.find((n) => n.id === selected) : undefined;
  const mapDraft = useFormDraft(roadmapId ?? "", { title: detail?.roadmap.title ?? "", description: detail?.roadmap.description ?? "" });
  const nodeDraft = useFormDraft(node?.id ?? "", nodeFormValues(node));
  const sortedNodesForSelect = useMemo(
    () => [...(detail?.nodes ?? [])].sort((a, b) => a.title.localeCompare(b.title, "ja") || a.id.localeCompare(b.id)),
    [detail?.nodes],
  );

  const dirty =
    mapDraft.dirty ||
    nodeDraft.dirty ||
    resourceProtected ||
    creationProtected ||
    mapRecovery.blocked ||
    nodeRecovery.blocked ||
    saveRecovery.blocked ||
    !!newNodeTitle.trim();
  const confirmDeparture = () =>
    window.confirm(
      saveRecovery.blocked
        ? "未保存の変更・未登録資料、または保存結果が不明なマップ・項目があります。移動で編集中の入力を失う可能性があり、遅い保存や別画面の変更が反映される可能性もあります。このまま移動しますか？"
        : creationProtected || mapRecovery.blocked || nodeRecovery.blocked
        ? "ノート・マップ・学習項目の作成結果は不明です。作成された可能性がある操作を再実行すると重複することがあります。このまま移動しますか？"
        : "未保存の変更、または未登録・登録結果を確認中の資料があります。このまま移動しますか？",
    );
  useBlocker({ shouldBlockFn: () => dirty && !confirmDeparture(), enableBeforeUnload: dirty });

  function selectNode(id: string | undefined) {
    if (id === selected || busy) return;
    if ((nodeDraft.dirty || resourceProtected || creationProtected) && !confirmDeparture()) return;
    setSelected(id);
  }

  function toggleTool(tool: "settings" | "new-map") {
    const next = activeTool === tool ? "none" : tool;
    setActiveTool(next);
    if (next !== "settings" && mapStatus === "保存しました") setMapStatus("");
  }

  const mapStatusIncomplete = mapStatus !== "" && mapStatus !== "保存しました";
  const showSettings =
    activeTool === "settings" ||
    mapDraft.dirty ||
    mapStatusIncomplete ||
    (saveRecovery.blocked && saveRecovery.recovery?.attempt.target.kind === "map");
  const showNewMap = activeTool === "new-map" || mapRecovery.blocked;
  const shellBreadcrumbs = detail && detail.roadmap.id === roadmapId
    ? [{ label: "学習マップ", to: "/workspaces/$workspaceId/roadmaps" as const }, { label: detail.roadmap.title }]
    : [{ label: "学習マップ" }];

  return (
    <WorkspaceShell workspaceId={workspaceId} breadcrumbs={shellBreadcrumbs}>
      <main className="map-workspace">
        {error && (
          <div className="map-feedback">
            <Feedback error>{error}</Feedback>
          </div>
        )}
        <GraphSaveRecovery recovery={saveRecovery} onRead={() => { void readSavedGraph(); }} />
        {refreshFailed && (
          <div className="map-feedback">
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                const recover = retryDisplay.current;
                if (!recover) return;
                setBusy(true);
                void recover()
                  .then(() => {
                    setError("");
                    setRefreshFailed(false);
                    retryDisplay.current = null;
                  })
                  .catch(() => setError("最新の表示を取得できませんでした。接続を確認して再取得してください。"))
                  .finally(() => setBusy(false));
              }}
            >
              最新の表示を再取得
            </button>
          </div>
        )}

        {detail && detail.roadmap.id === roadmapId ? (
          <>
            <div className="map-topbar">
              <div className="map-topbar-left">
                <details className="map-switcher" ref={switcherRef}>
                  <summary className="map-switcher-trigger">
                    <span className="map-switcher-title">{detail.roadmap.title}</span>
                    <span className="count-badge">{detail.nodes.length}項目</span>
                  </summary>
                  <div className="map-switcher-menu">
                    <nav aria-label="マップ一覧">
                      {maps.map((map) => (
                        <Link
                          key={map.id}
                          to="/workspaces/$workspaceId/roadmaps/$roadmapId"
                          params={{ workspaceId, roadmapId: map.id }}
                          activeOptions={{ includeSearch: false }}
                          activeProps={{ className: "active-map" }}
                          className={map.id === roadmapId ? "active-map" : undefined}
                          onClick={() => {
                            if (switcherRef.current) switcherRef.current.open = false;
                          }}
                        >
                          {map.title}
                        </Link>
                      ))}
                    </nav>
                    <button
                      type="button"
                      className="secondary compact-btn map-switcher-new"
                      onClick={() => {
                        if (switcherRef.current) switcherRef.current.open = false;
                        toggleTool("new-map");
                      }}
                    >
                      + 新しいマップを作成
                    </button>
                  </div>
                </details>
                {detail.roadmap.description && <span className="map-topbar-desc">{detail.roadmap.description}</span>}
              </div>

              <div className="map-topbar-actions">
                <div className="layout-direction-toggle" role="group" aria-label="レイアウトの向き">
                  <button
                    type="button"
                    className={`direction-btn${direction === "LR" ? " is-active" : ""}`}
                    aria-pressed={direction === "LR"}
                    onClick={() => setDirection("LR")}
                  >
                    横（左→右）
                  </button>
                  <button
                    type="button"
                    className={`direction-btn${direction === "TB" ? " is-active" : ""}`}
                    aria-pressed={direction === "TB"}
                    onClick={() => setDirection("TB")}
                  >
                    縦（上→下）
                  </button>
                </div>
                <button
                  type="button"
                  className="secondary"
                  aria-expanded={showSettings}
                  onClick={() => toggleTool("settings")}
                >
                  マップ設定
                </button>
              </div>
            </div>

            <section className="map-quick-add-strip" aria-label="学習項目の追加">
              <form
                className="node-create quick-add-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void createNode();
                }}
              >
                <label className="quick-add-title-field">
                  <span className="quick-add-label">新しい学習項目（必須）</span>
                  <input
                    ref={quickAddInputRef}
                    name="title"
                    value={newNodeTitle}
                    onChange={(event) => setNewNodeTitle(event.target.value)}
                    required
                    maxLength={200}
                    placeholder="トピック名を入力して Enter で追加（例: OAuth 2.0 / PKCE）"
                  />
                </label>
                {sortedNodesForSelect.length > 0 && (
                  <label className="quick-add-relation-field">
                    <span className="quick-add-label">前提・親トピック（任意）</span>
                    <select
                      name="quickRelation"
                      value={quickRelation}
                      disabled={busy || nodeRecovery.blocked}
                      onChange={(event) => setQuickRelation(event.target.value)}
                    >
                      <option value="">なし（独立トピックとして追加）</option>
                      <optgroup label="前提トピック（選択項目 → 新規項目）">
                        {sortedNodesForSelect.map((item) => (
                          <option key={`pre:${item.id}`} value={`PREREQUISITE:${item.id}`}>
                            前提: {item.title} → 新規項目
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="親トピック（親 → 新規項目）">
                        {sortedNodesForSelect.map((item) => (
                          <option key={`par:${item.id}`} value={`PARENT:${item.id}`}>
                            親: {item.title} → 新規項目
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </label>
                )}
                <button disabled={busy || nodeRecovery.blocked}>学習項目を追加</button>
              </form>
              <CreationRecovery
                kind="node"
                workspaceId={workspaceId}
                recovery={nodeRecovery}
                onRead={() => {
                  void readCreatedNodes();
                }}
              />
            </section>

            {showNewMap && (
              <section className="map-drawer-panel map-drawer-inline" aria-label="新しいマップの作成">
                <div className="map-drawer-header">
                  <h2>新しいマップ</h2>
                  {!mapRecovery.blocked && (
                    <button type="button" className="secondary compact-btn" onClick={() => setActiveTool("none")}>
                      閉じる
                    </button>
                  )}
                </div>
                <form
                  className="node-create"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void createMap(event.currentTarget);
                  }}
                >
                  <label>
                    新しいマップ（必須）
                    <input name="title" required maxLength={200} disabled={busy} placeholder="例: Distributed Systems" />
                  </label>
                  <button disabled={busy || mapRecovery.blocked}>マップを作成</button>
                </form>
                <CreationRecovery
                  kind="map"
                  workspaceId={workspaceId}
                  recovery={mapRecovery}
                  onRead={() => {
                    void mapRecovery.read(
                      async () => z.object({ roadmaps: z.array(roadmapSchema) }).parse(await request(`/roadmaps${scope}`)).roadmaps,
                    );
                  }}
                />
              </section>
            )}
            {showSettings && (
              <section className="map-drawer-panel map-drawer-inline" aria-label="マップ設定">
                <div className="map-drawer-header">
                  <h2>マップ設定</h2>
                  {!mapDraft.dirty && !saveRecovery.blocked && (
                    <button
                      type="button"
                      className="secondary compact-btn"
                      onClick={() => {
                        setMapStatus("");
                        setActiveTool("none");
                      }}
                    >
                      閉じる
                    </button>
                  )}
                </div>
                <form
                  className="map-toolbar"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (busy || saveRecovery.blocked || graphSavePending.current) return;
                    setActiveTool("settings");
                    setMapStatus("保存中…");
                    void saveMap().then((saved) =>
                      setMapStatus(
                        saved === "unknown"
                          ? "unknown"
                          : saved
                          ? "保存しました"
                          : "保存に失敗しました。入力を保持しています。再試行してください。",
                      ),
                    );
                  }}
                >
                  <label>
                    マップ名（必須）
                    <input
                      name="title"
                      value={mapDraft.values.title}
                      disabled={busy}
                      onChange={(e) => {
                        mapDraft.change("title", e.target.value);
                        setMapStatus("");
                      }}
                      required
                      maxLength={200}
                    />
                  </label>
                  <label>
                    マップの説明（任意）
                    <input
                      name="description"
                      value={mapDraft.values.description}
                      disabled={busy}
                      onChange={(e) => {
                        mapDraft.change("description", e.target.value);
                        setMapStatus("");
                      }}
                      maxLength={10000}
                    />
                  </label>
                  <p role="status">
                    {mapStatus === "unknown"
                      ? saveRecovery.blocked
                        ? "保存結果は不明です。現在の保存済み内容を確認してください。"
                        : "前の保存結果は不明です。次に保存すると新たな保存要求を送ります。"
                      : mapStatus || (mapDraft.dirty ? "未保存の変更" : "保存済み")}
                  </p>
                  <button disabled={busy || saveRecovery.blocked}>マップを保存</button>
                  <button
                    type="button"
                    disabled={busy}
                    className="danger"
                    onClick={() => {
                      if (confirm("このマップと学習項目・関係を削除しますか？"))
                        void act(
                          async (markCommitted) => {
                            await request(`/roadmaps/${encodeURIComponent(roadmapId)}${scope}`, "DELETE");
                            markCommitted();
                            await navigate({ to: "/workspaces/$workspaceId/roadmaps", params: { workspaceId }, ignoreBlocker: true });
                          },
                          async () => {
                            await navigate({ to: "/workspaces/$workspaceId/roadmaps", params: { workspaceId }, ignoreBlocker: true });
                          },
                        );
                    }}
                  >
                    マップを削除
                  </button>
                </form>
              </section>
            )}

            <div className={`map-layout${node ? " has-inspector" : ""}`} aria-busy={busy}>
              <section className="map-center">
                <MapCanvas
                  key={`map:${detail.roadmap.id}`}
                  detail={detail}
                  direction={direction}
                  selected={selected}
                  highlightedNodeId={highlightedNodeId}
                  busy={busy}
                  fitTrigger={fitTrigger}
                  focusRequest={focusRequest}
                  onSelect={selectNode}
                  onFocusSelected={(id) => setFocusRequest((prev) => ({ id, seq: (prev?.seq ?? 0) + 1 }))}
                  onRequestFirstTopic={() => quickAddInputRef.current?.focus()}
                />
              </section>
              {node && (
                <aside className="node-details" aria-label="学習項目の詳細">
                  <NodeDetails
                    key={node.id}
                    node={node}
                    busy={busy}
                    draft={nodeDraft}
                    saveBlocked={saveRecovery.blocked}
                    canSave={() => !graphSavePending.current}
                    onClose={() => selectNode(undefined)}
                    onSave={saveNode}
                    onDelete={() =>
                      act(async (markCommitted) => {
                        await request(`/nodes/${node.id}${scope}`, "DELETE");
                        markCommitted();
                        setSelected(undefined);
                        await refresh();
                      })
                    }
                  />
                  <NodeRelations
                    key={`relations:${node.id}`}
                    node={node}
                    detail={detail}
                    busy={busy}
                    onSelectNode={(targetId) => {
                      selectNode(targetId);
                      setFocusRequest((prev) => ({ id: targetId, seq: (prev?.seq ?? 0) + 1 }));
                    }}
                    onAddEdge={addEdge}
                    onDeleteEdge={deleteEdge}
                  />
                  <NodeDocuments nodeId={node.id} workspaceId={workspaceId} onCreationProtectionChange={setCreationProtected} />
                  <ResourcePanel
                    key={`sources:${node.id}`}
                    workspaceId={workspaceId}
                    target={{ kind: "node", id: node.id }}
                    onDraftProtectionChange={setResourceProtected}
                    onChange={() => {
                      void refresh().catch((e) => setError(e.message));
                    }}
                  />
                </aside>
              )}
            </div>
          </>
        ) : (
          <div className="page-container page-narrow map-collection">
            <div className="collection-header">
              <div className="collection-title-group">
                <div className="collection-title-row">
                  <h1>学習マップ</h1>
                  <span className="count-badge" aria-label={`${maps.length}件`}>{maps.length}</span>
                </div>
                <p className="collection-subtitle">
                  トピックと前提・関連を登録するだけで、学ぶ順番がわかる学習マップを自動で整列します。
                </p>
              </div>
            </div>
            {maps.length > 0 ? (
              <div className="map-card-grid map-collection-grid">
                {maps.map((map) => (
                  <Link
                    key={map.id}
                    className="object-card map-summary-card"
                    to="/workspaces/$workspaceId/roadmaps/$roadmapId"
                    params={{ workspaceId, roadmapId: map.id }}
                  >
                    <span className="object-card-title">{map.title}</span>
                    {map.description && (
                      <span className="object-card-desc" aria-hidden="true">
                        {map.description}
                      </span>
                    )}
                    <span className="object-card-meta" aria-hidden="true">
                      マップを開く →
                    </span>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <h2>最初の学習マップを作成しましょう</h2>
                <p>マップ名を入力して作成すると、トピックの登録だけで見やすい学習フローが自動生成されます。</p>
              </div>
            )}
            <section className="surface-card map-create-card" aria-label="新しいマップを作成">
              <h3>新しいマップを作成</h3>
              <form
                className="node-create"
                onSubmit={(event) => {
                  event.preventDefault();
                  void createMap(event.currentTarget);
                }}
              >
                <label>
                  新しいマップ（必須）
                  <input name="title" required maxLength={200} disabled={busy} placeholder="例: Backend Engineering" />
                </label>
                <button disabled={busy || mapRecovery.blocked}>マップを作成</button>
              </form>
              <CreationRecovery
                kind="map"
                workspaceId={workspaceId}
                recovery={mapRecovery}
                onRead={() => {
                  void mapRecovery.read(
                    async () => z.object({ roadmaps: z.array(roadmapSchema) }).parse(await request(`/roadmaps${scope}`)).roadmaps,
                  );
                }}
              />
            </section>
          </div>
        )}
      </main>
    </WorkspaceShell>
  );
}
