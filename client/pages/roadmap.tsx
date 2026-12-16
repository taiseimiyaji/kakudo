import { WorkspaceHeader } from "../../components/navigation/workspace-nav";
import { Feedback } from "../../components/common/feedback";
import { nextNodePosition } from "../../modules/roadmap/layout";
import { ResourcePanel } from "../../components/resources/resource-panel";
import { NodeDocuments } from "../../components/editor/node-documents";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useBlocker, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { z } from "zod";
import { request, UnknownMutationOutcome } from "../api";
import { requestCreation } from "../creation-request";
import { useCreationRecovery } from "../hooks/use-creation-recovery";
import { CreationRecovery } from "../../components/common/creation-recovery";
import { roadmapDetailSchema, roadmapSchema, learningNodeSchema, edgeSchema, nodePatch, type RoadmapDetail, type Roadmap, type LearningNode, type RoadmapEdge, type EdgeSide } from "../../shared/roadmap";
import { MapCanvas } from "../../components/roadmap/map-canvas";
import { useFormDraft } from "../hooks/use-form-draft";
import { NodeDetails, nodeFormValues } from "../../components/roadmap/node-details";
import { requestGraphSave, readGraphSave, type GraphSaveTarget, type GraphSaveCurrent, type GraphSaveOutcome } from "../graph-save";
import { useGraphSaveRecovery } from "../hooks/use-graph-save-recovery";
import { GraphSaveRecovery } from "../../components/roadmap/graph-save-recovery";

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
  const [selected, setSelected] = useState<string | undefined>(nodeId);
  const [selectedEdge, setSelectedEdge] = useState<string>();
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
  const nodeCreationPending = useRef(false); const nodeCreationReadPending = useRef(false);
  const saveRecovery = useGraphSaveRecovery(workspaceId, roadmapId); const graphSavePending = useRef(false);
  const resourceProtectedRef = useRef(false);
  useLayoutEffect(() => { resourceProtectedRef.current = resourceProtected; }, [resourceProtected]);
  const mounted = useRef(true);
  const mapCreationPending = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const refreshVersion = useRef(0);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const list = z.object({ roadmaps: z.array(roadmapSchema) }).parse(await request(`/roadmaps${scope}`));
        const result = roadmapId ? roadmapDetailSchema.parse(await request(`/roadmaps/${encodeURIComponent(roadmapId)}${scope}`)) : null;
        if (active) { setMaps(list.roadmaps); setDetail(result); }
      } catch (e) { if (active) setError((e as Error).message); }
    }
    void load();
    return () => { active = false; };
  }, [scope, roadmapId]);

  async function act(work: (markCommitted: () => void) => Promise<void>, recoverAfterCommit?: () => Promise<void>) {
    setBusy(true); setError(""); setRefreshFailed(false); retryDisplay.current = null;
    let committed = false;
    try { await work(() => { committed = true; }); return true; } catch (e) {
      if (!mounted.current) return false;
      if (committed) {
        const recover = recoverAfterCommit ?? (roadmapId ? refresh : null);
        if (recover) {
          try { await recover(); setError(""); return true; }
          catch { /* The write is confirmed; only the view refresh failed. */ }
        }
        setError("変更は保存されましたが、最新の表示を取得できませんでした。再取得してください。");
        retryDisplay.current = recover; setRefreshFailed(!!recover);
        return true;
      }
      // Scoped recovery panels present unknown mutation outcomes.
      if (e instanceof UnknownMutationOutcome) { setError(""); return false; }
      setError((e as Error).message);
      // Roll back optimistic positions, then reconcile writes whose response was lost.
      setDetail((current) => current ? { ...current } : current);
      if (roadmapId) {
        try { await refresh(); }
        catch { setError(`${(e as Error).message} サーバーの最新状態を確認できません。接続を確認して再読み込みしてください。`); }
      }
      return false;
    }
    finally { if (mounted.current) setBusy(false); }
  }
  async function createMap(form: HTMLFormElement) {
    if (mapCreationPending.current || busy || mapRecovery.blocked) return;
    const title = String(new FormData(form).get("title"));
    mapCreationPending.current = true;
    let createdId: string | undefined;
    try {
      await act(async (markCommitted) => {
        const { roadmap } = await requestCreation(`/roadmaps${scope}`, { title }, z.object({ roadmap: roadmapSchema }).refine(({ roadmap }) => roadmap.workspaceId === workspaceId && roadmap.title === title.trim())).catch((e) => { if (mounted.current && e instanceof UnknownMutationOutcome) mapRecovery.unknown(title); throw e; });
        createdId = roadmap.id; markCommitted();
        if (!mounted.current) return;
        setMaps((current) => [...current, roadmap]); form.reset();
        await navigate({ to: "/workspaces/$workspaceId/roadmaps/$roadmapId", params: { workspaceId, roadmapId: roadmap.id } });
      }, async () => { if (createdId) await navigate({ to: "/workspaces/$workspaceId/roadmaps/$roadmapId", params: { workspaceId, roadmapId: createdId } }); });
    } finally { mapCreationPending.current = false; }
  }
  async function createNode() {
    if (nodeCreationPending.current || busy || nodeRecovery.blocked || !roadmapId || !detail) return;
    const title = newNodeTitle; nodeCreationPending.current = true;
    try {
      await act(async (markCommitted) => {
        const { node } = await requestCreation(`/nodes${scope}`, { roadmapId, title, ...nextNodePosition(detail.nodes) }, z.object({ node: z.object({ id: z.string().min(1), roadmapId: z.literal(roadmapId), title: z.literal(title.trim()) }) })).catch((e) => { if (mounted.current && e instanceof UnknownMutationOutcome) nodeRecovery.unknown(title); throw e; });
        markCommitted();
        if (!mounted.current) return;
        // Only acknowledge the submitted input; a later human input is a new draft.
        setNewNodeTitle((current) => current === title ? "" : current);
        await refresh();
        if (!nodeDraft.dirty && !resourceProtectedRef.current && !creationProtectedRef.current) setSelected(node.id);
      });
    } finally { nodeCreationPending.current = false; }
  }
  async function readCreatedNodes() {
    if (nodeCreationReadPending.current || !roadmapId) return;
    nodeCreationReadPending.current = true;
    try {
      await nodeRecovery.read(async () => {
        const version = ++refreshVersion.current;
        const result = roadmapDetailSchema.parse(await request(`/roadmaps/${encodeURIComponent(roadmapId)}${scope}`));
        if (!mounted.current || version !== refreshVersion.current || result.roadmap.id !== roadmapId || result.roadmap.workspaceId !== workspaceId) throw new Error("Creation context changed");
        setDetail(result);
        mapDraft.reconcile({ title: result.roadmap.title, description: result.roadmap.description });
        const refreshedNode = result.nodes.find((item) => item.id === selected);
        if (refreshedNode) nodeDraft.reconcile(nodeFormValues(refreshedNode));
        const refreshedEdge = result.edges.find((item) => item.id === selectedEdge);
        if (refreshedEdge) edgeDraft.reconcile({ sourceSide: refreshedEdge.sourceSide, targetSide: refreshedEdge.targetSide });
        return result.nodes;
      });
    } finally { nodeCreationReadPending.current = false; }
  }
  async function saveGraph(target: GraphSaveTarget, acknowledge: (result: GraphSaveCurrent) => void): Promise<GraphSaveOutcome> {
    if (graphSavePending.current || busy || saveRecovery.blocked) return "unknown";
    graphSavePending.current = true; let uncertain = false;
    try {
      const saved = await act(async (markCommitted) => {
        const result = await requestGraphSave(target).catch((error) => { if (mounted.current && error instanceof UnknownMutationOutcome) { uncertain = true; (target.kind === "map" ? mapDraft : nodeDraft).retainEdits(); saveRecovery.unknown(target); } throw error; });
        markCommitted(); if (!mounted.current) return;
        acknowledge(result); await refresh();
      });
      return uncertain ? "unknown" : saved;
    } finally { graphSavePending.current = false; }
  }
  function saveMap(): Promise<GraphSaveOutcome> {
    if (!roadmapId || !detail) return Promise.resolve(false);
    const submitted = mapDraft.values;
    return saveGraph({ kind: "map", workspaceId, mapId: roadmapId, name: detail.roadmap.title, input: submitted }, (result) => { if (result.kind === "map") mapDraft.acknowledge({ title: result.saved.title, description: result.saved.description }, submitted); });
  }
  function saveNode(data: z.infer<typeof nodePatch>): Promise<GraphSaveOutcome> {
    if (!roadmapId || !node) return Promise.resolve(false);
    const submitted = nodeDraft.values;
    return saveGraph({ kind: "node", workspaceId, mapId: roadmapId, nodeId: node.id, name: node.title, input: data }, (result) => { if (result.kind === "node") nodeDraft.acknowledge(nodeFormValues({ ...result.saved, stats: node.stats }), submitted); });
  }
  async function readSavedGraph() {
    await saveRecovery.read(async (target) => {
      const version = ++refreshVersion.current;
      const result = await readGraphSave(target);
      if (!mounted.current || version !== refreshVersion.current) throw new Error("Save context changed");
      // Read-only comparison: never replace the human's editable form or selection.
      return result;
    });
  }
  async function refresh() {
    const version = ++refreshVersion.current;
    const [payload, listPayload] = await Promise.all([
      request(`/roadmaps/${encodeURIComponent(roadmapId!)}${scope}`), request(`/roadmaps${scope}`),
    ]);
    const result = roadmapDetailSchema.parse(payload);
    const list = z.object({ roadmaps: z.array(roadmapSchema) }).parse(listPayload);
    if (version !== refreshVersion.current) return;
    setDetail(result); setMaps(list.roadmaps);
    mapDraft.reconcile({ title: result.roadmap.title, description: result.roadmap.description });
    const refreshedNode = result.nodes.find((node) => node.id === selected);
    if (refreshedNode) nodeDraft.reconcile(nodeFormValues(refreshedNode));
    const refreshedEdge = result.edges.find((edge) => edge.id === selectedEdge);
    if (refreshedEdge) edgeDraft.reconcile({ sourceSide: refreshedEdge.sourceSide, targetSide: refreshedEdge.targetSide });
  }
  const node = detail && detail.roadmap.id === roadmapId ? detail.nodes.find((n) => n.id === selected) : undefined;
  const mapDraft = useFormDraft(roadmapId ?? "", { title: detail?.roadmap.title ?? "", description: detail?.roadmap.description ?? "" });
  const nodeDraft = useFormDraft(node?.id ?? "", nodeFormValues(node));
  const edge = detail?.edges.find((e) => e.id === selectedEdge);
  const edgeDraft = useFormDraft<{ sourceSide: EdgeSide; targetSide: EdgeSide }>(edge?.id ?? "", { sourceSide: edge?.sourceSide ?? "bottom", targetSide: edge?.targetSide ?? "top" });
  const dirty = mapDraft.dirty || nodeDraft.dirty || edgeDraft.dirty || resourceProtected || creationProtected || mapRecovery.blocked || nodeRecovery.blocked || saveRecovery.blocked || !!newNodeTitle.trim();
  const confirmDeparture = () => window.confirm(saveRecovery.blocked
    ? "未保存の変更・未登録資料、または保存結果が不明なマップ・項目があります。移動で編集中の入力を失う可能性があり、遅い保存や別画面の変更が反映される可能性もあります。このまま移動しますか？"
    : creationProtected || mapRecovery.blocked || nodeRecovery.blocked
    ? "ノート・マップ・学習項目の作成結果は不明です。作成された可能性がある操作を再実行すると重複することがあります。このまま移動しますか？"
    : "未保存の変更、または未登録・登録結果を確認中の資料があります。このまま移動しますか？");
  useBlocker({ shouldBlockFn: () => dirty && !confirmDeparture(), enableBeforeUnload: dirty });
  function selectNode(id: string | undefined) {
    if (id === selected || busy) return;
    if ((nodeDraft.dirty || edgeDraft.dirty || resourceProtected || creationProtected) && !confirmDeparture()) return;
    setSelected(id); setSelectedEdge(undefined);
  }
  function selectEdge(id: string | undefined) {
    if (busy) return false;
    if (id === selectedEdge) return true;
    if (edgeDraft.dirty && !window.confirm("未保存の変更を破棄して移動しますか？")) return false;
    setSelectedEdge(id); return true;
  }
  return <main className="map-workspace">
    <WorkspaceHeader workspaceId={workspaceId} wide title={<h1 className="header-page-title">学習マップ</h1>} />
    {error && <div className="map-feedback"><Feedback error>{error}</Feedback></div>}
    <GraphSaveRecovery recovery={saveRecovery} onRead={() => { void readSavedGraph(); }} />
    {refreshFailed && <div className="map-feedback"><button className="secondary" disabled={busy} onClick={() => { const recover = retryDisplay.current; if (!recover) return; setBusy(true); void recover().then(() => { setError(""); setRefreshFailed(false); retryDisplay.current = null; }).catch(() => setError("最新の表示を取得できませんでした。接続を確認して再取得してください。")).finally(() => setBusy(false)); }}>最新の表示を再取得</button></div>}
    <div className="map-layout" aria-busy={busy}>
      <aside className="explorer"><h2>マップ一覧</h2>
        <nav>{maps.map((map) => <Link key={map.id} to="/workspaces/$workspaceId/roadmaps/$roadmapId" params={{ workspaceId, roadmapId: map.id }} activeOptions={{ includeSearch: false }} activeProps={{ className: "active-map" }} className={map.id === roadmapId ? "active-map" : undefined}>{map.title}</Link>)}</nav>
        <form onSubmit={(event) => { event.preventDefault(); void createMap(event.currentTarget); }}>
          <label>新しいマップ（必須）<input name="title" required maxLength={200} disabled={busy} /></label><button disabled={busy || mapRecovery.blocked}>マップを作成</button>
        </form>
        <CreationRecovery kind="map" workspaceId={workspaceId} recovery={mapRecovery} onRead={() => { void mapRecovery.read(async () => z.object({ roadmaps: z.array(roadmapSchema) }).parse(await request(`/roadmaps${scope}`)).roadmaps); }} />
        <div className="explorer-shortcuts">
          <Link to="/workspaces/$workspaceId/resources" params={{ workspaceId }}>参考資料</Link>
          <Link to="/workspaces/$workspaceId/reviews" params={{ workspaceId }}>レビュー履歴</Link>
          <Link to="/workspaces/$workspaceId/documents" params={{ workspaceId }}>ノート</Link>
        </div>
      </aside>
      <section className="map-center">
        {detail && detail.roadmap.id === roadmapId ? <>
          <form className="map-toolbar" onSubmit={(event) => { event.preventDefault(); if (busy || saveRecovery.blocked || graphSavePending.current) return; setMapStatus("保存中…"); void saveMap().then((saved) => setMapStatus(saved === "unknown" ? "unknown" : saved ? "保存しました" : "保存に失敗しました。入力を保持しています。再試行してください。")); }}>
            <label>マップ名（必須）<input name="title" value={mapDraft.values.title} disabled={busy} onChange={(e) => { mapDraft.change("title", e.target.value); setMapStatus(""); }} required maxLength={200} /></label>
            <label>マップの説明（任意）<input name="description" value={mapDraft.values.description} disabled={busy} onChange={(e) => { mapDraft.change("description", e.target.value); setMapStatus(""); }} maxLength={10000} /></label>
            <p role="status">{mapStatus === "unknown" ? saveRecovery.blocked ? "保存結果は不明です。現在の保存済み内容を確認してください。" : "前の保存結果は不明です。次に保存すると新たな保存要求を送ります。" : mapStatus || (mapDraft.dirty ? "未保存の変更" : "保存済み")}</p>
            <button disabled={busy || saveRecovery.blocked}>マップを保存</button>
            <button type="button" disabled={busy} className="danger" onClick={() => { if (confirm("このマップと学習項目・接続を削除しますか？")) void act(async (markCommitted) => { await request(`/roadmaps/${encodeURIComponent(roadmapId)}${scope}`, "DELETE"); markCommitted(); await navigate({ to: "/workspaces/$workspaceId/roadmaps", params: { workspaceId }, ignoreBlocker: true }); }, async () => { await navigate({ to: "/workspaces/$workspaceId/roadmaps", params: { workspaceId }, ignoreBlocker: true }); }); }}>マップを削除</button>
          </form>
          <form className="node-create" onSubmit={(event) => { event.preventDefault(); void createNode(); }}>
            <label>新しい学習項目（必須）<input name="title" value={newNodeTitle} onChange={(event) => setNewNodeTitle(event.target.value)} required maxLength={200} /></label><button disabled={busy || nodeRecovery.blocked}>学習項目を追加</button>
          </form>
          <CreationRecovery kind="node" workspaceId={workspaceId} recovery={nodeRecovery} onRead={() => { void readCreatedNodes(); }} />
          <MapCanvas key={`map:${detail.roadmap.id}`} detail={detail} selected={selected} onSelect={selectNode} busy={busy} selectedEdgeId={selectedEdge} onSelectEdge={selectEdge} edgeDraft={edgeDraft}
            onMove={async (id, x, y) => { await act(async (markCommitted) => { const { node: saved } = await request<{ node: LearningNode }>(`/nodes/${id}${scope}`, "PATCH", { positionX: x, positionY: y }); markCommitted(); if (node?.id === id) { const result = learningNodeSchema.parse({ ...saved, stats: node.stats }); nodeDraft.acknowledge({ x: String(result.positionX), y: String(result.positionY) }); } await refresh(); }); }}
            onConnect={async (sourceId, targetId, type, sourceSide, targetSide) => { await act(async (markCommitted) => { await request(`/edges${scope}`, "POST", { roadmapId, sourceId, targetId, type, sourceSide, targetSide }); markCommitted(); await refresh(); }); }}
            onUpdateEdge={(id, sourceSide, targetSide) => act(async (markCommitted) => { const { edge } = await request<{ edge: RoadmapEdge }>(`/edges/${id}${scope}`, "PATCH", { sourceSide, targetSide }); markCommitted(); const saved = edgeSchema.parse(edge); edgeDraft.acknowledge({ sourceSide: saved.sourceSide, targetSide: saved.targetSide }, edgeDraft.values); await refresh(); })}
            onDeleteEdge={async (id) => { await act(async (markCommitted) => { await request(`/edges/${id}${scope}`, "DELETE"); markCommitted(); await refresh(); }); }} />
        </> : <p className="empty-state">マップを選択するか、新しく作成してください。</p>}
      </section>
      <aside className="node-details">{node ? <><NodeDetails key={node.id} node={node} busy={busy} draft={nodeDraft} saveBlocked={saveRecovery.blocked} canSave={() => !graphSavePending.current}
        onSave={saveNode}
        onDelete={() => act(async (markCommitted) => { await request(`/nodes/${node.id}${scope}`, "DELETE"); markCommitted(); setSelected(undefined); await refresh(); })} /><NodeDocuments nodeId={node.id} workspaceId={workspaceId} onCreationProtectionChange={setCreationProtected} /><ResourcePanel key={`sources:${node.id}`} workspaceId={workspaceId} target={{ kind: "node", id: node.id }} onDraftProtectionChange={setResourceProtected} onChange={() => { void refresh().catch((e) => setError(e.message)); }} /></> : <p>学習項目を選択すると、学習目標と詳細を編集できます。</p>}</aside>
    </div>
  </main>;
}
