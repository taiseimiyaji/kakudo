import { WorkspaceHeader } from "../../components/navigation/workspace-nav";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { workspaceResponseSchema } from "../../shared/workspace";
import { documentSchema, type DocumentMetadata } from "../../shared/document";
import { roadmapSchema, type Roadmap } from "../../shared/roadmap";
import { resourceSchema, type Resource } from "../../shared/resource";
import { request } from "../api";
import { label } from "../labels";

type ReviewSummary = { id: string; documentId: string; documentTitle: string; type: string; status: string; provider: string; createdAt: string };

type Overview = {
  name: string;
  roadmaps: Roadmap[];
  documents: DocumentMetadata[];
  resources: Resource[];
  reviews: ReviewSummary[];
};

type State = { status: "loading" | "missing" | "error" } | { status: "ready"; data: Overview };

function formatShortDate(iso: string) {
  return new Date(iso).toLocaleString("ja-JP", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

export default function WorkspacePage() {
  const { workspaceId = "default" } = useParams({ strict: false });
  const navigate = useNavigate();
  const [state, setState] = useState<State>({ status: "loading" });
  const [creatingNote, setCreatingNote] = useState(false);
  const [noteTitle, setNoteTitle] = useState("");
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteError, setNoteError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const q = `?workspaceId=${encodeURIComponent(workspaceId)}`;
    async function load() {
      try {
        const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}`, { signal: controller.signal });
        if (response.status === 404) { setState({ status: "missing" }); return; }
        if (!response.ok) throw new Error("Workspace unavailable");
        const { workspace } = workspaceResponseSchema.parse(await response.json());
        const [mapsRes, docsRes, resRes, revRes] = await Promise.all([
          request(`/roadmaps${q}`, "GET", undefined, { signal: controller.signal }).catch(() => ({ roadmaps: [] })),
          request(`/documents${q}`, "GET", undefined, { signal: controller.signal }).catch(() => ({ documents: [] })),
          request(`/resources${q}`, "GET", undefined, { signal: controller.signal }).catch(() => ({ resources: [] })),
          request<{ reviews: ReviewSummary[] }>(`/reviews${q}`, "GET", undefined, { signal: controller.signal }).catch(() => ({ reviews: [] })),
        ]);
        if (controller.signal.aborted) return;
        const roadmaps = z.object({ roadmaps: z.array(roadmapSchema) }).catch({ roadmaps: [] }).parse(mapsRes).roadmaps;
        const documents = z.object({ documents: z.array(documentSchema) }).catch({ documents: [] }).parse(docsRes).documents;
        const resources = z.object({ resources: z.array(resourceSchema) }).catch({ resources: [] }).parse(resRes).resources;
        const reviews = Array.isArray(revRes?.reviews) ? revRes.reviews : [];
        setState({ status: "ready", data: { name: workspace.name, roadmaps, documents, resources, reviews } });
      } catch {
        if (!controller.signal.aborted) setState({ status: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, [workspaceId]);

  async function handleCreateNote(event: React.FormEvent) {
    event.preventDefault();
    if (noteBusy || !noteTitle.trim()) return;
    setNoteBusy(true);
    setNoteError("");
    try {
      const payload = await request(`/documents?workspaceId=${encodeURIComponent(workspaceId)}`, "POST", { title: noteTitle.trim(), nodeIds: [] });
      const { document } = z.object({ document: documentSchema }).parse(payload);
      await navigate({ to: "/workspaces/$workspaceId/documents/$documentId", params: { workspaceId, documentId: document.id }, search: { focusNewNote: document.id } });
    } catch (e) {
      setNoteError(e instanceof Error ? e.message : "ノートを作成できませんでした。");
      setNoteBusy(false);
    }
  }

  if (state.status !== "ready") {
    const title = state.status === "loading" ? "ワークスペースを読み込んでいます" : state.status === "missing" ? "ワークスペースの準備が必要です" : "ワークスペースに接続できません";
    return <main className="workspace"><div className="page-container page-narrow"><div className="surface-card"><a href="/">← Kakudo</a><h1>{title}</h1>{state.status !== "loading" && <p className="intro">READMEの初期セットアップとデータベースの起動を確認してください。</p>}</div></div></main>;
  }

  const { name, roadmaps, documents, resources, reviews } = state.data;
  const headingTitle = name === "My Knowledge Workspace" ? "ホーム" : name;

  return (
    <>
      <WorkspaceHeader workspaceId={workspaceId} />
      <main className="workspace workspace-home">
        <section className="dashboard-top">
          <div className="page-container dashboard-top-inner">
            <div className="dashboard-title-group">
              <h1>{headingTitle}</h1>
              <div className="dashboard-metrics" aria-label="ワークスペースの件数">
                <Link to="/workspaces/$workspaceId/roadmaps" params={{ workspaceId }} className="metric-chip">学習マップ <strong>{roadmaps.length}</strong></Link>
                <Link to="/workspaces/$workspaceId/documents" params={{ workspaceId }} className="metric-chip">ノート <strong>{documents.length}</strong></Link>
                <Link to="/workspaces/$workspaceId/resources" params={{ workspaceId }} className="metric-chip">参考資料 <strong>{resources.length}</strong></Link>
                <Link to="/workspaces/$workspaceId/reviews" params={{ workspaceId }} className="metric-chip">レビュー <strong>{reviews.length}</strong></Link>
              </div>
            </div>
            <div className="dashboard-actions">
              <button type="button" onClick={() => { setCreatingNote((open) => !open); setNoteError(""); }}>+ 新しいノート</button>
              <Link className="secondary-link" to="/workspaces/$workspaceId/roadmaps" params={{ workspaceId }}>学習マップを開く</Link>
            </div>
          </div>
        </section>

        <div className="page-container dashboard-content">
          {creatingNote && (
            <form className="quick-create-bar" onSubmit={(e) => { void handleCreateNote(e); }}>
              <label>新しいノート名
                <input value={noteTitle} onChange={(e) => setNoteTitle(e.target.value)} placeholder="例: OAuth 2.0 と PKCE の整理" required maxLength={200} disabled={noteBusy} autoFocus />
              </label>
              <div className="quick-create-actions">
                <button disabled={noteBusy || !noteTitle.trim()}>{noteBusy ? "作成中…" : "作成して編集"}</button>
                <button type="button" className="secondary" disabled={noteBusy} onClick={() => setCreatingNote(false)}>閉じる</button>
              </div>
              {noteError && <p role="alert" className="error">{noteError}</p>}
            </form>
          )}

          <div className="dashboard-grid">
            <div className="dashboard-main">
              <section className="dashboard-section" aria-labelledby="home-notes-heading">
                <div className="section-header">
                  <h2 id="home-notes-heading">最近のノート <span className="count-badge">{documents.length}</span></h2>
                  <Link className="section-more" to="/workspaces/$workspaceId/documents" params={{ workspaceId }}>すべて見る →</Link>
                </div>
                {documents.length > 0 ? (
                  <ul className="object-card-list">
                    {documents.slice(0, 6).map((doc) => (
                      <li key={doc.id}>
                        <Link className="object-card" to="/workspaces/$workspaceId/documents/$documentId" params={{ workspaceId, documentId: doc.id }}>
                          <span className="object-card-title">{doc.title}</span>
                          <span className="object-card-meta">更新 {formatShortDate(doc.updatedAt)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="empty-state compact-empty">
                    <p>まだノートがありません。</p>
                    <button type="button" className="secondary" onClick={() => setCreatingNote(true)}>最初のノートを作成</button>
                  </div>
                )}
              </section>

              <section className="dashboard-section" aria-labelledby="home-maps-heading">
                <div className="section-header">
                  <h2 id="home-maps-heading">学習マップ <span className="count-badge">{roadmaps.length}</span></h2>
                  <Link className="section-more" to="/workspaces/$workspaceId/roadmaps" params={{ workspaceId }}>すべて見る →</Link>
                </div>
                {roadmaps.length > 0 ? (
                  <div className="map-card-grid">
                    {roadmaps.slice(0, 4).map((map) => (
                      <Link key={map.id} className="object-card map-summary-card" to="/workspaces/$workspaceId/roadmaps/$roadmapId" params={{ workspaceId, roadmapId: map.id }}>
                        <span className="object-card-title">{map.title}</span>
                        {map.description && <span className="object-card-desc">{map.description}</span>}
                        <span className="object-card-meta">マップを開く →</span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="empty-state compact-empty">
                    <p>学習マップがありません。</p>
                    <Link className="secondary-link" to="/workspaces/$workspaceId/roadmaps" params={{ workspaceId }}>学習マップを作成</Link>
                  </div>
                )}
              </section>
            </div>

            <aside className="dashboard-side" aria-label="レビューと参考資料">
              <section className="dashboard-section" aria-labelledby="home-reviews-heading">
                <div className="section-header">
                  <h2 id="home-reviews-heading">最近のレビュー <span className="count-badge">{reviews.length}</span></h2>
                  <Link className="section-more" to="/workspaces/$workspaceId/reviews" params={{ workspaceId }}>すべて見る →</Link>
                </div>
                {reviews.length > 0 ? (
                  <ul className="compact-object-list">
                    {reviews.slice(0, 5).map((rev) => (
                      <li key={rev.id}>
                        <Link className="compact-object-row" to="/workspaces/$workspaceId/documents/$documentId" params={{ workspaceId, documentId: rev.documentId }} search={{ reviewId: rev.id }}>
                          <span className="compact-object-title">{rev.documentTitle}</span>
                          <span className="compact-object-badges">
                            <span className="pill pill-accent">{label(rev.type)}</span>
                            <span className="pill" data-status={rev.status}>{label(rev.status)}</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="empty-state compact-empty">
                    <p>レビュー履歴はまだありません。ノート画面からAIレビューを実行できます。</p>
                  </div>
                )}
              </section>

              <section className="dashboard-section" aria-labelledby="home-resources-heading">
                <div className="section-header">
                  <h2 id="home-resources-heading">参考資料 <span className="count-badge">{resources.length}</span></h2>
                  <Link className="section-more" to="/workspaces/$workspaceId/resources" params={{ workspaceId }}>すべて見る →</Link>
                </div>
                {resources.length > 0 ? (
                  <ul className="compact-object-list">
                    {resources.slice(0, 5).map((res) => (
                      <li key={res.id} className="compact-resource-row">
                        <a href={res.url} target="_blank" rel="noreferrer" className="compact-object-title">{res.title || res.url}</a>
                        <span className="resource-type-pill">{label(res.type)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="empty-state compact-empty">
                    <p>登録された参考資料はありません。</p>
                    <Link className="section-more" to="/workspaces/$workspaceId/resources" params={{ workspaceId }}>資料を登録する →</Link>
                  </div>
                )}
              </section>
            </aside>
          </div>
        </div>
      </main>
    </>
  );
}
