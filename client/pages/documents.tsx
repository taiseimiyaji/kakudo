import { WorkspaceHeader } from "../../components/navigation/workspace-nav";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useElementScrollRestoration, useNavigate, useParams } from "@tanstack/react-router";
import { z } from "zod";
import { documentSchema, type DocumentMetadata } from "../../shared/document";
import { request } from "../api";
import { readNote } from "../../modules/document/reading";
export default function DocumentsPage() {
  const { workspaceId = "default" } = useParams({ strict: false });
  return <DocumentsList key={workspaceId} workspaceId={workspaceId} />;
}
function DocumentsList({ workspaceId }: { workspaceId: string }) {
  const navigate = useNavigate();
  const savedScroll = useElementScrollRestoration({ getElement: () => window });
  const listRef = useRef<HTMLUListElement>(null);
  const keyboardRetry = useRef(false);
  const [documents, setDocuments] = useState<DocumentMetadata[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState("");

  useEffect(() => readNote({
    load: async (signal) => z.object({ documents: z.array(documentSchema) }).refine(({ documents }) => documents.every((doc) => doc.workspaceId === workspaceId)).parse(await request(`/documents?workspaceId=${encodeURIComponent(workspaceId)}`, "GET", undefined, { signal })).documents,
    onData: (documents) => { setDocuments(documents); setLoading(false); },
    onError: (e) => { setError(e.message); setLoading(false); },
  }), [workspaceId, version]);
  useLayoutEffect(() => {
    // The list arrives after the router's render event, so restore once its rows exist.
    // A keyboard choice in the loading shell must stay visible after the rows arrive.
    if (loading || error) return;
    const focusIsFree = document.activeElement === document.body;
    if (savedScroll && focusIsFree) window.scrollTo(savedScroll.scrollX, savedScroll.scrollY);
    if (!keyboardRetry.current) return;
    keyboardRetry.current = false;
    if (!focusIsFree) return;
    // The retry button was removed; resume keyboard navigation at the restored list position.
    const links = Array.from(listRef.current?.querySelectorAll("a") ?? []);
    const visible = links.find((link) => { const { top, bottom } = link.getBoundingClientRect(); return top >= 0 && bottom <= innerHeight; });
    (visible ?? links[0])?.focus({ preventScroll: !!visible });
  }, [error, loading, savedScroll]);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    if (createBusy || !newTitle.trim()) return;
    setCreateBusy(true);
    setCreateError("");
    try {
      const payload = await request(`/documents?workspaceId=${encodeURIComponent(workspaceId)}`, "POST", { title: newTitle.trim(), nodeIds: [] });
      const { document } = z.object({ document: documentSchema }).parse(payload);
      await navigate({ to: "/workspaces/$workspaceId/documents/$documentId", params: { workspaceId, documentId: document.id }, search: { focusNewNote: document.id } });
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : "ノートを作成できませんでした。");
      setCreateBusy(false);
    }
  }

  const trimmed = query.trim().toLowerCase();
  const visibleDocuments = trimmed ? documents.filter((doc) => doc.title.toLowerCase().includes(trimmed)) : documents;

  return <>
    <WorkspaceHeader workspaceId={workspaceId} />
    <main className="workspace page-container">
      <div className="collection-header">
        <div className="collection-title-group">
          <div className="collection-title-row"><h1>ノート</h1><span className="count-badge" aria-label={`${documents.length}件`}>{documents.length}</span></div>
        </div>
        <div className="collection-actions">
          {documents.length > 0 && (
            <input className="collection-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ノート名で絞り込み…" aria-label="ノート名で絞り込み" />
          )}
          <button type="button" onClick={() => { setCreating((open) => !open); setCreateError(""); }}>+ 新しいノート</button>
        </div>
      </div>

      {creating && (
        <form className="quick-create-bar" onSubmit={(e) => { void handleCreate(e); }}>
          <label>新しいノート名
            <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="ノートのタイトルを入力" required maxLength={200} disabled={createBusy} autoFocus />
          </label>
          <div className="quick-create-actions">
            <button disabled={createBusy || !newTitle.trim()}>{createBusy ? "作成中…" : "作成して編集"}</button>
            <button type="button" className="secondary" disabled={createBusy} onClick={() => setCreating(false)}>閉じる</button>
          </div>
          {createError && <p role="alert" className="error">{createError}</p>}
        </form>
      )}

      {error && <div className="error-actions"><p role="alert" className="error">{error}</p><button onClick={(event) => { keyboardRetry.current = event.detail === 0; setError(""); setLoading(true); setVersion((value) => value + 1); }}>ノート一覧を再読み込み</button></div>}
      {loading ? <p role="status" className="status-banner">ノートを読み込んでいます…</p> : !error && !documents.length ? <div className="empty-state">
        <h2>最初のノートを作成しましょう</h2>
        <p>上の「+ 新しいノート」からすぐ書き始めるか、学習マップの項目から紐づけて作成できます。</p>
        <div className="workspace-actions">
          <button type="button" onClick={() => setCreating(true)}>+ 新しいノートを作成</button>
          <Link className="secondary-link" to="/workspaces/$workspaceId/roadmaps" params={{ workspaceId }}>学習マップを開く →</Link>
        </div>
      </div> : !error && trimmed && !visibleDocuments.length ? <div className="empty-state compact-empty"><p>「{query}」に一致するノートはありません。</p></div> : null}

      <ul ref={listRef} className="document-list">{visibleDocuments.map((doc) => <li key={doc.id}><Link to="/workspaces/$workspaceId/documents/$documentId" params={{ workspaceId, documentId: doc.id }} aria-describedby={`document-updated-${doc.id}`}>{doc.title}</Link><small className="document-updated" id={`document-updated-${doc.id}`}>最終更新 <time dateTime={doc.updatedAt}>{new Date(doc.updatedAt).toLocaleString("ja-JP", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZoneName: "short" })}</time></small></li>)}</ul>
    </main>
  </>;
}
