import { useEffect, useRef, useState } from "react";
import { useBlocker, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { documentSchema } from "../../shared/document";
import { request, UnknownMutationOutcome } from "../../client/api";
import { requestCreation } from "../../client/creation-request";
import { useCreationRecovery } from "../../client/hooks/use-creation-recovery";
import { CreationRecovery } from "../common/creation-recovery";

export function QuickNoteCreate({
  workspaceId,
  open,
  placeholder = "ノートのタイトルを入力",
  onClose,
  onCreated,
}: {
  workspaceId: string;
  open: boolean;
  placeholder?: string;
  onClose: () => void;
  onCreated?: () => void;
}) {
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(true);
  const pending = useRef(false);
  const recovery = useCreationRecovery(`quick-note:${workspaceId}`);
  const scope = `workspaceId=${encodeURIComponent(workspaceId)}`;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const guardDeparture = busy || recovery.blocked;
  useBlocker({
    shouldBlockFn: () =>
      guardDeparture &&
      !window.confirm(
        "ノートの作成処理中、または作成結果が不明です。作成された可能性がある操作を再実行すると重複することがあります。このまま移動しますか？",
      ),
    enableBeforeUnload: guardDeparture,
  });

  const visible = open || busy || recovery.blocked;
  if (!visible) return null;

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim();
    if (pending.current || recovery.blocked || !trimmed) return;
    const originPathname = window.location.pathname;
    pending.current = true;
    setBusy(true);
    setError("");
    void requestCreation(
      `/documents?${scope}`,
      { title: trimmed, nodeIds: [] },
      z.object({ document: documentSchema }).refine(({ document }) => document.workspaceId === workspaceId && document.title === trimmed),
    )
      .then(({ document }) => {
        if (!mounted.current || window.location.pathname !== originPathname) return;
        setTitle("");
        onCreated?.();
        return navigate({
          to: "/workspaces/$workspaceId/documents/$documentId",
          params: { workspaceId, documentId: document.id },
          search: { focusNewNote: document.id },
          ignoreBlocker: true,
        });
      })
      .catch((e) => {
        if (!mounted.current || window.location.pathname !== originPathname) return;
        if (e instanceof UnknownMutationOutcome) recovery.unknown(trimmed);
        else setError(e instanceof Error ? e.message : "ノートを作成できませんでした。");
      })
      .finally(() => {
        pending.current = false;
        if (mounted.current) setBusy(false);
      });
  }

  return (
    <div className="quick-create-wrap">
      <form className="quick-create-bar" onSubmit={handleSubmit}>
        <label>
          新しいノート名
          <input
            name="title"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setError("");
            }}
            placeholder={placeholder}
            required
            maxLength={200}
            disabled={busy}
            autoFocus
          />
        </label>
        <div className="quick-create-actions">
          <button disabled={busy || recovery.blocked || !title.trim()}>{busy ? "作成中…" : "作成して編集"}</button>
          <button
            type="button"
            className="secondary"
            disabled={busy || recovery.blocked}
            onClick={() => {
              setError("");
              onClose();
            }}
          >
            閉じる
          </button>
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </form>
      <CreationRecovery
        kind="note"
        workspaceId={workspaceId}
        recovery={recovery}
        onRead={() => {
          void recovery.read(async () =>
            z
              .object({ documents: z.array(documentSchema) })
              .refine(({ documents }) => documents.every((doc) => doc.workspaceId === workspaceId))
              .parse(await request(`/documents?${scope}`)).documents,
          );
        }}
      />
    </div>
  );
}
