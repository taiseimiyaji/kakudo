import { noteSavePresentation } from "../../modules/editor/note-presentation";
import { NoteSession, type NoteBase, type NoteState } from "../../modules/editor/note-session";
import { WorkspaceShell } from "../../components/navigation/workspace-shell";
import { DocumentNodes } from "../../components/editor/document-nodes";
import { NoteSaveComparison } from "../../components/editor/note-save-comparison";
import { LocalRecoveryPanel } from "../../components/editor/local-recovery-panel";
import { findingHighlight, type FindingSelection } from "../../modules/editor/review-highlight";
import { ReviewPanel } from "../../components/reviews/review-panel";
import { ResourcePanel } from "../../components/resources/resource-panel";
import { Feedback } from "../../components/common/feedback";
import { PasteDialog } from "../../components/editor/paste-dialog";
import type { InterceptedPaste } from "../../modules/editor/paste-policy";
import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { Link, useBlocker, useElementScrollRestoration, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { request } from "../api";
import { documentDetailSchema, documentLinksSchema, type DocumentDetail } from "../../shared/document";
import { MarkdownEditor, type MarkdownEditorHandle } from "../../components/editor/markdown-editor";
import { MarkdownPreview } from "../../components/editor/preview";
import { captureReadingPosition, restoreReadingPosition, type ReadingPosition } from "../../modules/editor/read-position";
import { checkResourceRegistration, registerResource } from "../resource-registration";
import { readNote } from "../../modules/document/reading";
import { NoteWriter } from "../note-write";
import { NoteLocalRecovery } from "../note-local-recovery";
import type { LocalCandidate } from "../local-recovery";
import "../note-editor.css";

const MemoReviewPanel = memo(ReviewPanel);
const MemoDocumentNodes = memo(DocumentNodes);
const MemoResourcePanel = memo(ResourcePanel);
const MemoLocalRecoveryPanel = memo(LocalRecoveryPanel);

const NoteTitleField = memo(function NoteTitleField({
  title,
  hidden,
  composing,
  titleRef,
  onTitleChange,
  onCompositionChange,
  onEnterBody,
}: {
  title: string;
  hidden: boolean;
  composing: boolean;
  titleRef: RefObject<HTMLTextAreaElement | null>;
  onTitleChange: (value: string) => void;
  onCompositionChange: (value: boolean) => void;
  onEnterBody: () => void;
}) {
  return (
    <label className="document-title" hidden={hidden}>
      <span className="visually-hidden">ノート名（必須）</span>
      <span className="document-title-grow" data-replicated-value={`${title}\u200b`}>
        <textarea
          ref={titleRef}
          rows={1}
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          onCompositionStart={() => onCompositionChange(true)}
          onCompositionEnd={() => onCompositionChange(false)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !composing && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
              event.preventDefault();
              onEnterBody();
            }
          }}
          maxLength={200}
          required
          placeholder="タイトル"
        />
      </span>
    </label>
  );
});

export default function DocumentPage() {
  const { workspaceId = "default", documentId = "" } = useParams({ strict: false });
  return <DocumentRead key={`${workspaceId}:${documentId}`} workspaceId={workspaceId} documentId={documentId} />;
}

function DocumentRead({ workspaceId, documentId }: { workspaceId: string; documentId: string }) {
  const navigate = useNavigate();
  const savedScroll = useElementScrollRestoration({ getElement: () => window });
  const { reviewId, focusNewNote: focusNewNoteId } = useSearch({ from: "/workspaces/$workspaceId/documents/$documentId" });
  const [creationFocusIntent] = useState(() => focusNewNoteId === documentId);
  const [loaded, setLoaded] = useState<{ data: DocumentDetail; focusAvailable: boolean } | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (focusNewNoteId === undefined) return;
    // Consume the instruction before a slow read can be interrupted by Back.
    void navigate({ to: "/workspaces/$workspaceId/documents/$documentId", params: { workspaceId, documentId }, search: { reviewId }, replace: true });
  }, [documentId, focusNewNoteId, navigate, reviewId, workspaceId]);
  useEffect(() => readNote({
    load: async (signal) => documentDetailSchema.refine(({ document }) => document.id === documentId && document.workspaceId === workspaceId).parse(await request(`/documents/${encodeURIComponent(documentId)}?workspaceId=${encodeURIComponent(workspaceId)}`, "GET", undefined, { signal })),
    onData: (data) => setLoaded({ data, focusAvailable: document.activeElement === document.body }),
    onError: (e) => setError(e.message),
  }), [documentId, workspaceId, version]);
  useLayoutEffect(() => {
    // The body mounts after the router's first scroll pass; its render event can still reset scrolling.
    if (!loaded?.data.content || !loaded.focusAvailable || error || !savedScroll) return;
    const frame = requestAnimationFrame(() => window.scrollTo(savedScroll.scrollX, savedScroll.scrollY));
    return () => cancelAnimationFrame(frame);
  }, [error, loaded, savedScroll]);
  if (error) return <WorkspaceShell workspaceId={workspaceId} breadcrumbs={[{ label: "ノート", to: "/workspaces/$workspaceId/documents" }]}><main className="workspace"><div className="page-container page-narrow"><div className="surface-card"><h1>ノートを開けません</h1><p role="alert" className="error">{error}</p><div className="workspace-actions"><button onClick={() => { setError(""); setVersion((value) => value + 1); }}>ノートを再取得</button><Link className="secondary-link" to="/workspaces/$workspaceId/roadmaps" params={{ workspaceId }}>学習マップへ戻る</Link></div></div></div></main></WorkspaceShell>;
  if (!loaded) return <WorkspaceShell workspaceId={workspaceId} breadcrumbs={[{ label: "ノート", to: "/workspaces/$workspaceId/documents" }]}><main className="workspace"><div className="page-container page-narrow"><p role="status" className="status-banner">読み込み中…</p></div></main></WorkspaceShell>;
  return <DocumentSession initial={loaded.data} focusOnEntry={creationFocusIntent && loaded.focusAvailable} />;
}

function DocumentSession({ initial, focusOnEntry }: { initial: DocumentDetail; focusOnEntry: boolean }) {
  const { id, workspaceId } = initial.document;
  const navigate = useNavigate();
  const { reviewId: initialRunId } = useSearch({ from: "/workspaces/$workspaceId/documents/$documentId" });
  const focusNewNote = initial.content === "" && focusOnEntry;
  const [selection, setSelection] = useState<FindingSelection | null>(null);
  const [nodes, setNodes] = useState(initial.nodes);
  const [confirmedNodes, setConfirmedNodes] = useState({ version: 0, writeId: initial.document.lastWriteId });
  const [contextVersion, setContextVersion] = useState(0);
  const [resourceVersion, setResourceVersion] = useState(0);
  const [resourceConfirmation, setResourceConfirmation] = useState("");
  const [resourceProtected, setResourceProtected] = useState(false);
  const [associationProtected, setAssociationProtected] = useState(false);
  const [reviewProtected, setReviewProtected] = useState(false);
  const [paste, setPaste] = useState<InterceptedPaste | null>(null);
  const editorRef = useRef<MarkdownEditorHandle>(null);
  const readingRef = useRef<HTMLElement>(null);
  const readingPosition = useRef<ReadingPosition | null>(null);
  const editPosition = useRef<ReadingPosition | null>(null);
  const [localRecovery] = useState(() => new NoteLocalRecovery(workspaceId, id));
  const [writer] = useState(() => new NoteWriter(workspaceId, id));
  useEffect(() => { writer.activate(); return () => writer.close(); }, [writer]);
  const [session] = useState(() => new NoteSession(
    { content: initial.content, title: initial.document.title, hash: initial.contentHash, writeId: initial.document.lastWriteId, revisionId: initial.document.currentRevisionId },
    (draft) => writer.save(draft),
    (draft, generation) => localRecovery.confirmed(draft, generation),
    (draft) => localRecovery.generationFor(draft),
  ));
  useEffect(() => { void localRecovery.activate(session.getSnapshot); return () => localRecovery.close(); }, [localRecovery, session]);
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const localView = useSyncExternalStore(localRecovery.subscribe, localRecovery.getSnapshot);
  const { content, title, revisionId, dirty, saving, retryRequired, outcomeUnknown, localRecoveryPending, localRecoveryCanceled, error } = state;
  const deferredContent = useDeferredValue(content);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const programmaticRecovery = useRef(false);
  const restoredBody = useRef<string | null>(null);
  const canceledRedoBody = useRef<string | null>(null);
  const [restoreUndo, setRestoreUndo] = useState(false);
  const [restoreBase, setRestoreBase] = useState<NoteBase | null>(null);
  useEffect(() => { if (outcomeUnknown) localRecovery.onUnknownOutcome(session.getSnapshot()); }, [outcomeUnknown, localRecovery, session]);
  const [composing, setComposing] = useState(false);
  const compositionChange = useCallback((value: boolean) => {
    session.setComposing(value);
    setComposing(value);
  }, [session]);
  const [mode, setMode] = useState<"read" | "edit">(initial.content ? "read" : "edit");
  const [sidebarTab, setSidebarTab] = useState<"review" | "goals" | "resources">("review");
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    if (initialRunId) return true;
    try { return localStorage.getItem("kakudo:note-sidebar") !== "hidden"; } catch { return true; }
  });
  const toggleSidebar = useCallback(() => {
    setSidebarOpen((current) => {
      const next = !current;
      try { localStorage.setItem("kakudo:note-sidebar", next ? "visible" : "hidden"); } catch { /* Only a display preference. */ }
      return next;
    });
  }, []);
  const focusRequested = useRef(false);

  useLayoutEffect(() => {
    if (mode === "edit" && focusRequested.current) {
      focusRequested.current = false;
      const position = readingPosition.current;
      readingPosition.current = null;
      if (position) editorRef.current?.restoreFocusAt(position);
      else editorRef.current?.restoreFocus();
    }
  }, [mode]);

  useLayoutEffect(() => {
    if (mode !== "read" || !editPosition.current) return;
    const position = editPosition.current;
    editPosition.current = null;
    restoreReadingPosition(readingRef.current?.querySelector(".markdown-preview") ?? null, position, content);
  }, [mode, content]);

  const [showPreview, setShowPreview] = useState(() => {
    try { return localStorage.getItem("kakudo:note-preview") === "visible"; } catch { return false; }
  });
  const pasteRef = useRef<InterceptedPaste | null>(null);
  useEffect(() => { const timer = setInterval(() => session.tick(), 1000); return () => clearInterval(timer); }, [session]);

  const openPaste = useCallback((value: InterceptedPaste) => {
    pasteRef.current = value;
    setResourceConfirmation("");
    session.setPaused(true);
    setPaste(value);
  }, [session]);

  const closePaste = useCallback((expected = pasteRef.current) => {
    if (pasteRef.current !== expected) return;
    pasteRef.current = null;
    setPaste(null);
    session.setPaused(false);
  }, [session]);

  const togglePreview = useCallback(() => {
    setShowPreview((current) => {
      const next = !current;
      try { localStorage.setItem("kakudo:note-preview", next ? "visible" : "hidden"); } catch { /* Only a display preference. */ }
      return next;
    });
  }, []);

  const [latest, setLatest] = useState<DocumentDetail | null>(null);
  const [recoveryError, setRecoveryError] = useState("");
  const [recovering, setRecovering] = useState(false);
  const latestOrRecoveringRef = useRef(false);
  useLayoutEffect(() => { latestOrRecoveringRef.current = !!latest || recovering; }, [latest, recovering]);
  const latestPanelRef = useRef<HTMLElement>(null);
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const focusRetryAfterBase = useRef(false);
  useLayoutEffect(() => {
    if (!focusRetryAfterBase.current || latest || !retryRequired) return;
    focusRetryAfterBase.current = false;
    saveButtonRef.current?.focus();
  }, [latest, retryRequired]);
  const latestReadVersion = useRef(0);
  const latestReadStop = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => { latestReadStop.current?.(); }, []);

  const invalidateLatest = useCallback(() => {
    latestReadVersion.current++;
    latestReadStop.current?.();
    setLatest(null);
    setRecovering(false);
  }, []);

  const busy = saving || recovering;
  const savePresentation = noteSavePresentation(state, { recovering, composing, paste: !!paste });
  const showEdit = useCallback(() => {
    if (mode === "edit") editorRef.current?.restoreFocus();
    else {
      readingPosition.current = captureReadingPosition(readingRef.current?.querySelector(".markdown-preview") ?? null, document.querySelector(".app-topbar"));
      focusRequested.current = true;
      setMode("edit");
    }
  }, [mode]);

  const enterBodyFromTitle = useCallback(() => { editorRef.current?.restoreFocus(); }, []);
  const highlight = useMemo(() => findingHighlight(selection, revisionId, content), [selection, revisionId, content]);
  const departureProtected = dirty || busy || outcomeUnknown || localRecoveryPending || !!paste || resourceProtected || associationProtected || reviewProtected;
  useBlocker({
    shouldBlockFn: () => departureProtected && !window.confirm("未保存・保存中・保存結果不明の変更、未追加の引用、未登録・登録結果を確認中の資料、または受付・指摘更新の結果を確認中のレビューがあります。このまま移動しますか？"),
    enableBeforeUnload: departureProtected,
  });

  const save = useCallback(async () => {
    if (await session.save(true)) {
      invalidateLatest();
      setRecoveryError("");
    }
  }, [session, invalidateLatest]);

  const editTitle = useCallback((value: string) => {
    session.edit({ title: value });
    localRecovery.onHumanEdit(session.getSnapshot());
    setRestoreUndo(false);
    setRestoreBase(null);
  }, [session, localRecovery]);

  const editContent = useCallback((value: string, historyEvent: "undo" | "redo" | null) => {
    if (!programmaticRecovery.current) {
      if (historyEvent === "redo" && canceledRedoBody.current === value) session.requireExplicitLocalSave();
      else if (historyEvent === null) canceledRedoBody.current = null;
    }
    session.edit({ content: value });
    if (!programmaticRecovery.current) {
      localRecovery.onHumanEdit(session.getSnapshot());
      setRestoreUndo(false);
      setRestoreBase(null);
    }
  }, [session, localRecovery]);

  const sameRestoreBase = useCallback((saved: NoteBase) => {
    return !!restoreBase && saved.content === restoreBase.content && saved.title === restoreBase.title && saved.hash === restoreBase.hash && saved.writeId === restoreBase.writeId;
  }, [restoreBase]);

  const restoreCandidate = useCallback((candidate: LocalCandidate) => {
    const current = session.getSnapshot();
    if (current.dirty || current.saving || current.outcomeUnknown || (current.retryRequired && !current.localRecoveryCanceled) || pasteRef.current || !editorRef.current) return;
    session.restoreLocalDraft({ title: candidate.title, content: candidate.content });
    programmaticRecovery.current = true;
    try { editorRef.current.restoreContent(candidate.content); }
    catch (err) { session.abortLocalRestore(); setRecoveryError(err instanceof Error ? err.message : "端末下書きを編集器へ復元できませんでした。"); return; }
    finally { programmaticRecovery.current = false; }
    restoredBody.current = candidate.content;
    canceledRedoBody.current = null;
    setRestoreBase({ ...current.saved });
    localRecovery.markRestored(candidate);
    setRestoreUndo(true);
    setMode((currentMode) => {
      if (currentMode === "edit") {
        editorRef.current?.restoreFocus();
        return currentMode;
      }
      focusRequested.current = true;
      return "edit";
    });
  }, [session, localRecovery]);

  const undoRestore = useCallback(() => {
    const current = session.getSnapshot();
    if (!restoreUndo || !current.localRecoveryPending || current.saving || pasteRef.current || !sameRestoreBase(current.saved)) {
      setRestoreUndo(false);
      return;
    }
    programmaticRecovery.current = true;
    try {
      if (!editorRef.current?.undoRestore()) return;
      session.cancelLocalRestore();
      canceledRedoBody.current = restoredBody.current;
      restoredBody.current = null;
      localRecovery.clearRestored();
      setRestoreUndo(false);
      setRestoreBase(null);
    } finally { programmaticRecovery.current = false; }
  }, [restoreUndo, sameRestoreBase, session, localRecovery]);

  const handleSelectFinding = useCallback((finding: FindingSelection | null) => {
    setSelection(finding);
    if (finding) setMode("edit");
  }, []);

  const handleRefreshNodes = useCallback(() => {
    setContextVersion((value) => value + 1);
  }, []);

  const handleLinkedRemovalConfirmed = useCallback(() => {
    if (latestOrRecoveringRef.current) setRecoveryError("項目の再取得で関連の状態が変わりました。最新の保存内容をもう一度確認してください。本文と名前は保持しています。");
    invalidateLatest();
  }, [invalidateLatest]);

  const handleSaveNodes = useCallback(async (nodeIds: string[], onWrite: (baseWriteId: string | null) => void) => {
    invalidateLatest();
    const result = await session.updateContext((baseWriteId) => {
      onWrite(baseWriteId);
      return request(`/documents/${id}/nodes?workspaceId=${encodeURIComponent(workspaceId)}`, "PATCH", { nodeIds, baseWriteId }).then((payload) => documentLinksSchema.parse(payload));
    });
    setNodes(result.nodes);
    setContextVersion((v) => v + 1);
  }, [id, workspaceId, session, invalidateLatest]);

  const resourceTarget = useMemo(() => ({ kind: "document" as const, id }), [id]);
  const recoveryNote = useMemo(() => ({ saved: state.saved }) as NoteState, [state.saved]);
  const handleLocalEnable = useCallback(() => { void localRecovery.enable(session.getSnapshot); }, [localRecovery, session]);
  const handleLocalDisable = useCallback(() => {
    if (confirm("このノートの端末内候補をすべて削除し、これからの保存も無効にしますか？サーバーの保存版は変わりません。")) void localRecovery.disable();
  }, [localRecovery]);
  const handleLocalRefresh = useCallback(() => { void localRecovery.refresh(); }, [localRecovery]);
  const handleLocalDiscard = useCallback((candidate: LocalCandidate) => {
    if (confirm("この端末の候補を破棄しますか？サーバーの保存版は変わりません。")) void localRecovery.discard(candidate);
  }, [localRecovery]);

  const jumpToLocalRecovery = useCallback(() => {
    if (!sidebarOpen) {
      setSidebarOpen(true);
      try { localStorage.setItem("kakudo:note-sidebar", "visible"); } catch { /* Only a display preference. */ }
      requestAnimationFrame(() => document.getElementById("local-recovery")?.scrollIntoView({ block: "start" }));
    } else {
      document.getElementById("local-recovery")?.scrollIntoView({ block: "start" });
    }
  }, [sidebarOpen]);

  // Only surface the detail banner when attention is genuinely required so normal
  // typing, IME composition, and background autosave never shift the writing layout.
  const showAttentionDetail = savePresentation.attention && !!savePresentation.detail;
  const showToolbar = mode === "edit" || showAttentionDetail || localView.candidates.length > 0;
  const saveDotState = savePresentation.attention ? "attention" : dirty || saving ? "pending" : "saved";
  const needsExplicitSave = retryRequired || localRecoveryPending || localRecoveryCanceled;
  const isSplitPreview = mode === "edit" && showPreview;
  const isFocusMode = !isSplitPreview && !sidebarOpen;

  const noteActions = (
    <div className="note-topbar-actions">
      <div className="mode-switch" role="group" aria-label="ノートの表示モード">
        <button
          className="secondary"
          aria-pressed={mode === "read"}
          disabled={!!paste}
          onClick={() => {
            if (mode === "edit") {
              editPosition.current = editorRef.current?.captureReadingAnchor(document.querySelector(".app-topbar")) ?? null;
              editorRef.current?.rememberPosition();
            }
            setMode("read");
          }}
        >
          閲覧
        </button>
        <button className="secondary" aria-pressed={mode === "edit"} disabled={!!paste} onClick={showEdit}>編集</button>
      </div>
      <span
        className="save-state"
        role="status"
        aria-atomic="true"
        data-attention={savePresentation.attention}
        data-state={saveDotState}
        title={savePresentation.detail || savePresentation.label}
      >
        <span className="save-dot" aria-hidden="true" />
        <span className="save-label">{savePresentation.label}</span>
      </span>
      <button
        ref={saveButtonRef}
        className={needsExplicitSave ? "note-save-btn is-attention" : "secondary note-save-btn"}
        disabled={busy || outcomeUnknown || !!paste || composing || !title.trim()}
        onClick={() => { void save(); }}
      >
        {localRecoveryCanceled ? "自動保存を再開" : localRecoveryPending ? "復元した下書きを保存" : retryRequired ? "保存を再試行" : "保存"}
      </button>
      <button
        type="button"
        className="secondary note-sidebar-toggle"
        data-sidebar-toggle
        aria-expanded={sidebarOpen}
        aria-controls="note-sidebar"
        title={sidebarOpen ? "サイドバーを閉じて執筆に集中" : "レビュー・目標・資料パネルを開く"}
        onClick={toggleSidebar}
      >
        {sidebarOpen ? "集中執筆" : "補助パネル"}
      </button>
    </div>
  );

  return (
    <div
      className="document-shell-root"
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "s") {
          event.preventDefault();
          if (!busy && !outcomeUnknown && !paste && !composing && title.trim()) void save();
        }
      }}
    >
      <WorkspaceShell
        workspaceId={workspaceId}
        breadcrumbs={[{ label: "ノート", to: "/workspaces/$workspaceId/documents" }, { label: title.trim() || "無題のノート" }]}
        actions={noteActions}
      >
        <main className="document-workspace">

      <div className={`note-layout${isSplitPreview ? " is-split-preview" : ""}${isFocusMode ? " is-focus-mode" : ""}`}>
        <div className="note-main">
          {error && (
            <p role="alert" className="error">
              {error} 自動保存を停止しています。入力内容はこの画面に残っています。
              {outcomeUnknown
                ? "直前の保存・引用がサーバーに反映されたかは不明です。タブを閉じたり再読み込みしたりすると、サーバーに反映されていない入力は復元できない可能性があります。「最新の保存内容を確認」で保存済みの本文と名前を確かめてください。この取得だけでは引用の成否は確定しません。現在の本文と名前を保存する場合だけ、「確認した内容を基準に再試行」の後に「保存を再試行」を押してください。確認だけでは保存しません。"
                : "再読み込みする前に本文と名前を確認してください。"}
            </p>
          )}
          {recoveryError && <p role="alert" className="error">{recoveryError}</p>}
          {retryRequired && (!localRecoveryPending || error) && (
            <div className="recovery-action-row">
              <button
                disabled={busy || !!paste}
                onClick={() => {
                  const version = ++latestReadVersion.current;
                  latestReadStop.current?.();
                  setLatest(null);
                  setRecovering(true);
                  setRecoveryError("");
                  latestReadStop.current = readNote({
                    load: async (signal) => documentDetailSchema.refine(({ document }) => document.id === id && document.workspaceId === workspaceId).parse(await request(`/documents/${id}?workspaceId=${encodeURIComponent(workspaceId)}`, "GET", undefined, { signal })),
                    onData: (data) => { if (version === latestReadVersion.current) { setLatest(data); setRecovering(false); } },
                    onError: (e) => { if (version === latestReadVersion.current) { setRecoveryError(e.message); setRecovering(false); } },
                  });
                }}
              >
                最新の保存内容を確認
              </button>
              {latest && <button className="secondary" onClick={() => latestPanelRef.current?.scrollIntoView({ block: "start" })}>取得した保存内容を見る</button>}
            </div>
          )}

          {showToolbar && (
            <div className="document-toolbar" data-attention={savePresentation.attention}>
              {mode === "edit" && (
                <>
                  <button className="secondary" data-preview-toggle aria-pressed={showPreview} disabled={!!paste} onClick={togglePreview}>
                    {showPreview ? "プレビューを非表示" : "プレビューを表示"}
                  </button>
                  <button className="secondary" disabled={!!paste} onClick={() => editorRef.current?.openSearch()}>本文を検索</button>
                </>
              )}
              <button className="secondary local-recovery-jump" onClick={jumpToLocalRecovery}>
                端末内の下書き{localView.candidates.length ? `（候補${localView.candidates.length}件）` : ""}
              </button>
              {showAttentionDetail && <p className="save-detail-banner" data-save-detail>{savePresentation.detail}</p>}
            </div>
          )}

          <div className={`note-paper${isSplitPreview ? " is-split-preview" : ""}`}>
            <NoteTitleField
              title={title}
              hidden={mode !== "edit"}
              composing={composing}
              titleRef={titleRef}
              onTitleChange={editTitle}
              onCompositionChange={compositionChange}
              onEnterBody={enterBodyFromTitle}
            />

            <div className={`editor-split${showPreview ? "" : " editor-only"}`} hidden={mode !== "edit"}>
              <section>
                <h2 className={showPreview ? "split-pane-label" : "visually-hidden"}>本文（Markdown）</h2>
                <MarkdownEditor
                  initialContent={initial.content}
                  focusOnMount={focusNewNote}
                  editorRef={editorRef}
                  onChange={editContent}
                  onPaste={openPaste}
                  onCompositionChange={compositionChange}
                  highlight={highlight}
                  highlightRequest={selection}
                />
              </section>
              {showPreview && (
                <section>
                  <h2 className="split-pane-label">プレビュー</h2>
                  <MarkdownPreview content={deferredContent} />
                </section>
              )}
            </div>

            {mode === "read" && (
              <section className="note-reading" aria-label="閲覧モード" ref={readingRef}>
                <div className="note-article-sheet">
                  <header className="note-article-header">
                    {nodes.length > 0 && (
                      <div className="note-topic-chips" aria-label="関連する学習項目">
                        {nodes.map((node) => (
                          <Link key={node.id} className="topic-chip" to="/workspaces/$workspaceId/roadmaps/$roadmapId" params={{ workspaceId, roadmapId: node.roadmapId }} search={{ nodeId: node.id }}>
                            {node.title}
                          </Link>
                        ))}
                      </div>
                    )}
                    <h2 className="note-reading-title">{title}</h2>
                  </header>
                  {content ? (
                    <MarkdownPreview content={content} label="ノート本文" trackSourcePosition />
                  ) : (
                    <p className="empty-state compact-empty">本文はまだありません。「編集」に切り替えて書き始めましょう。</p>
                  )}
                </div>
              </section>
            )}
          </div>

          {paste && (
            <PasteDialog
              paste={paste}
              quoteBlocked={outcomeUnknown || localRecoveryPending}
              onClose={() => closePaste(paste)}
              onResource={async (input) => {
                await registerResource(`/documents/${id}/resources?workspaceId=${encodeURIComponent(workspaceId)}`, workspaceId, input);
                setResourceVersion((v) => v + 1);
                closePaste(paste);
              }}
              onResourceCheck={(input) => checkResourceRegistration(`/documents/${id}/resources?workspaceId=${encodeURIComponent(workspaceId)}`, workspaceId, input)}
              onResourceConfirmed={(_resource, message) => {
                if (pasteRef.current !== paste) return;
                setResourceConfirmation(message);
                setResourceVersion((v) => v + 1);
                closePaste(paste);
              }}
              onQuote={async (sourceUrl, sourceTitle) => {
                await session.addQuote(
                  paste.content,
                  (draft) => writer.quote({ text: paste.text, sourceUrl, sourceTitle, from: paste.from, to: paste.to, ...draft }),
                  (nextContent) => {
                    if (!editorRef.current) throw new Error("ノートを閉じています");
                    programmaticRecovery.current = true;
                    try { editorRef.current.applyQuote(paste, nextContent); }
                    finally { programmaticRecovery.current = false; }
                  },
                );
                invalidateLatest();
                closePaste(paste);
              }}
            />
          )}
          {resourceConfirmation && <Feedback>{resourceConfirmation}</Feedback>}
          {latest && (
            <section className="latest-document" ref={latestPanelRef} aria-label="最新の保存内容">
              <h2>最新の保存内容</h2>
              <NoteSaveComparison title={title} content={content} nodes={nodes} latest={latest} />
              <p>
                編集中の本文と名前は保持されています。
                {outcomeUnknown
                  ? "この取得結果だけでは直前の保存・引用の成功・失敗は確定しません。現在の入力を保存すると、確認した本文と名前を置き換えます。"
                  : "確認後、現在の入力を保存する場合は再試行してください。"}
              </p>
              <button
                disabled={busy || !!paste}
                onClick={() => {
                  if (outcomeUnknown && !window.confirm("直前の保存・引用の結果は不明です。確認した保存内容を基準に、現在の本文と名前で置き換えるために保存を再開しますか？確認だけでは書き込みません。")) return;
                  session.acceptBase({
                    title: latest.document.title,
                    content: latest.content,
                    hash: latest.contentHash,
                    writeId: latest.document.lastWriteId,
                    revisionId: latest.document.currentRevisionId,
                  });
                  focusRetryAfterBase.current = true;
                  setNodes(latest.nodes);
                  setConfirmedNodes((current) => ({ version: current.version + 1, writeId: latest.document.lastWriteId }));
                  setContextVersion((v) => v + 1);
                  invalidateLatest();
                }}
              >
                確認した内容を基準に再試行
              </button>
            </section>
          )}
        </div>

        <aside id="note-sidebar" className="note-context note-sidebar" aria-label="ノートの補助情報" hidden={!sidebarOpen}>
          <div className="note-sidebar-card">
            <div
              className="note-sidebar-tabs"
              role="tablist"
              aria-label="補助パネル切替"
              onKeyDown={(event) => {
                const order = ["review", "goals", "resources"] as const;
                const current = order.indexOf(sidebarTab);
                let nextIndex = -1;
                if (event.key === "ArrowRight") nextIndex = (current + 1) % order.length;
                else if (event.key === "ArrowLeft") nextIndex = (current + order.length - 1) % order.length;
                else if (event.key === "Home") nextIndex = 0;
                else if (event.key === "End") nextIndex = order.length - 1;
                if (nextIndex === -1) return;
                event.preventDefault();
                const nextTab = order[nextIndex];
                setSidebarTab(nextTab);
                document.getElementById(`tab-${nextTab}`)?.focus();
              }}
            >
              <button type="button" role="tab" id="tab-review" aria-selected={sidebarTab === "review"} aria-controls="panel-review" className={`sidebar-tab${sidebarTab === "review" ? " is-active" : ""}`} onClick={() => setSidebarTab("review")}>
                レビュー{reviewProtected && <span className="tab-dot" title="確認中の操作あり" aria-label="（確認中の操作あり）" />}
              </button>
              <button type="button" role="tab" id="tab-goals" aria-selected={sidebarTab === "goals"} aria-controls="panel-goals" className={`sidebar-tab${sidebarTab === "goals" ? " is-active" : ""}`} onClick={() => setSidebarTab("goals")}>
                目標・関連{nodes.length > 0 && <span className="tab-count">{nodes.length}</span>}{associationProtected && <span className="tab-dot" title="未確定の変更あり" aria-label="（未確定の変更あり）" />}
              </button>
              <button type="button" role="tab" id="tab-resources" aria-selected={sidebarTab === "resources"} aria-controls="panel-resources" className={`sidebar-tab${sidebarTab === "resources" ? " is-active" : ""}`} onClick={() => setSidebarTab("resources")}>
                資料{resourceProtected && <span className="tab-dot" title="未確定の変更あり" aria-label="（未確定の変更あり）" />}
              </button>
            </div>

            <div className="note-sidebar-body">
              <div id="panel-review" role="tabpanel" aria-labelledby="tab-review" data-note-panel="review" hidden={sidebarTab !== "review"}>
                <MemoReviewPanel
                  documentId={id}
                  workspaceId={workspaceId}
                  revisionId={revisionId}
                  dirty={dirty || busy || retryRequired}
                  content={deferredContent}
                  onSelect={handleSelectFinding}
                  initialRunId={initialRunId}
                  contextVersion={contextVersion}
                  onReviewProtectionChange={setReviewProtected}
                />
              </div>
              <div id="panel-goals" role="tabpanel" aria-labelledby="tab-goals" data-note-panel="goals" hidden={sidebarTab !== "goals"}>
                <MemoDocumentNodes
                  documentId={id}
                  workspaceId={workspaceId}
                  nodes={nodes}
                  confirmation={confirmedNodes}
                  disabled={busy || !!paste}
                  writeBlocked={outcomeUnknown || localRecoveryPending}
                  onDraftProtectionChange={setAssociationProtected}
                  onRefresh={handleRefreshNodes}
                  onLinkedRemovalConfirmed={handleLinkedRemovalConfirmed}
                  onSave={handleSaveNodes}
                />
              </div>
              <div id="panel-resources" role="tabpanel" aria-labelledby="tab-resources" data-note-panel="resources" hidden={sidebarTab !== "resources"}>
                <MemoResourcePanel
                  workspaceId={workspaceId}
                  target={resourceTarget}
                  refresh={resourceVersion}
                  onDraftProtectionChange={setResourceProtected}
                />
              </div>
            </div>
          </div>

          <MemoLocalRecoveryPanel
            view={localView}
            note={recoveryNote}
            onEnable={handleLocalEnable}
            onDisable={handleLocalDisable}
            onRefresh={handleLocalRefresh}
            onRestore={restoreCandidate}
            onDiscard={handleLocalDiscard}
            canRestore={!dirty && !busy && (!retryRequired || localRecoveryCanceled) && !outcomeUnknown && !paste}
            canUndoRestore={restoreUndo && localRecoveryPending && !saving && !paste && sameRestoreBase(state.saved)}
            onUndoRestore={undoRestore}
          />

          <div className="note-manage-card">
            <details className="document-metadata">
              <summary>保存情報</summary>
              <p className="document-path">{initial.document.path}</p>
              <p aria-label="現在の保存版">保存版: {revisionId ?? "未作成（保存すると作成されます）"}</p>
            </details>
            <button
              className="danger note-delete-btn"
              disabled={busy || outcomeUnknown || localRecoveryPending || !!paste}
              onClick={() => {
                if (!confirm("このノートとMarkdownファイルを削除しますか？")) return;
                void session.remove(() => request(`/documents/${id}?workspaceId=${encodeURIComponent(workspaceId)}`, "DELETE")).then(async (removed) => {
                  if (!removed) return;
                  if (!await localRecovery.disable()) window.alert("ノートはサーバーから削除されましたが、端末内候補を消去できませんでした。ブラウザのサイトデータを確認してください。");
                  void navigate({ to: "/workspaces/$workspaceId/roadmaps", params: { workspaceId }, ignoreBlocker: true });
                });
              }}
            >
              ノートを削除
            </button>
          </div>
        </aside>
      </div>
        </main>
      </WorkspaceShell>
    </div>
  );
}
