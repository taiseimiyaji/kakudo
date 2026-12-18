import { label } from "../../client/labels";
import { Feedback } from "../common/feedback";
import { useRef, useState } from "react";
import type { useFormDraft } from "../../client/hooks/use-form-draft";
import type { z } from "zod";
import { nodePatch, nodeStatuses, type LearningNode } from "../../shared/roadmap";
import type { GraphSaveOutcome } from "../../client/graph-save";

export function nodeFormValues(node?: LearningNode) {
  return {
    title: node?.title ?? "",
    description: node?.description ?? "",
    status: node?.status ?? "NOT_STARTED",
    objectives: node?.learningObjectives.join("\n") ?? "",
    questions: node?.guidingQuestions.join("\n") ?? "",
  };
}

export function NodeDetails({
  node,
  busy,
  draft,
  onSave,
  onDelete,
  onClose,
  saveBlocked = false,
  canSave = () => true,
}: {
  node: LearningNode;
  busy: boolean;
  draft: ReturnType<typeof useFormDraft<ReturnType<typeof nodeFormValues>>>;
  onSave: (data: z.infer<typeof nodePatch>) => Promise<GraphSaveOutcome>;
  onDelete: () => Promise<boolean>;
  onClose?: () => void;
  saveBlocked?: boolean;
  canSave?: () => boolean;
}) {
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const advancedRef = useRef<HTMLDetailsElement>(null);
  const openAdvanced = () => {
    if (advancedRef.current) advancedRef.current.open = true;
  };
  const field = (name: keyof typeof draft.values) => ({
    value: draft.values[name],
    disabled: busy,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      draft.change(name, event.target.value);
      setStatus("");
    },
  });
  const statusText =
    status === "unknown"
      ? saveBlocked
        ? "保存結果は不明です。現在の保存済み内容を確認してください。"
        : "前の保存結果は不明です。次に保存すると新たな保存要求を送ります。"
      : status || (draft.dirty ? "未保存の変更" : "保存済み");

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || saveBlocked || !canSave()) return;
        const data = new FormData(event.currentTarget);
        const lines = (name: string) =>
          String(data.get(name))
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean);
        const parsed = nodePatch.safeParse({
          title: data.get("title"),
          description: data.get("description"),
          status: data.get("status"),
          learningObjectives: lines("objectives"),
          guidingQuestions: lines("questions"),
        });
        if (!parsed.success) {
          openAdvanced();
          setError("入力内容を確認してください。目標・問いは各100項目以内、1項目2000文字以内です。");
          return;
        }
        setError("");
        setStatus("保存中…");
        void onSave(parsed.data).then((saved) => {
          setStatus(
            saved === "unknown"
              ? "unknown"
              : saved
              ? "保存しました"
              : "保存に失敗しました。入力を保持しています。再試行してください。",
          );
        });
      }}
    >
      <div className="inspector-header">
        <div>
          <h2>{node.title}</h2>
          <div className="inspector-stats">
            <span className="pill pill-muted">ノート {node.stats.documents}</span>
            <span className="pill pill-muted">資料 {node.stats.sources}</span>
            {node.stats.openFindings > 0 && <span className="pill pill-warn">指摘 {node.stats.openFindings}</span>}
            {node.stats.outdatedReviews > 0 && <span className="pill pill-muted">更新前 {node.stats.outdatedReviews}</span>}
          </div>
        </div>
        {onClose && (
          <button type="button" className="secondary icon-btn" aria-label="詳細パネルを閉じる" onClick={onClose}>
            ×
          </button>
        )}
      </div>
      <div className="inspector-status-row">
        <Feedback>{statusText}</Feedback>
        <button className="compact-btn" disabled={busy || saveBlocked}>
          学習項目を保存
        </button>
      </div>
      {error && <Feedback error>{error}</Feedback>}
      <label>
        学習項目名（必須）
        <input name="title" {...field("title")} required maxLength={200} />
      </label>
      <label>
        学習状態
        <select name="status" {...field("status")}>
          {nodeStatuses.map((s) => (
            <option key={s} value={s}>
              {label(s)}
            </option>
          ))}
        </select>
      </label>
      <label>
        学習目標（任意・1行1項目）
        <textarea name="objectives" {...field("objectives")} rows={4} placeholder="1行に1つずつ目標を入力" />
      </label>
      <details className="inspector-advanced" ref={advancedRef} onInvalid={openAdvanced}>
        <summary>詳細設定（説明・問い・削除）</summary>
        <div className="inspector-advanced-body">
          <label>
            説明（任意）
            <textarea name="description" {...field("description")} rows={3} maxLength={10000} onInvalid={openAdvanced} />
          </label>
          <label>
            考えるための問い（任意・1行1項目）
            <textarea name="questions" {...field("questions")} rows={3} onInvalid={openAdvanced} />
          </label>
          <button
            className="danger"
            type="button"
            disabled={busy}
            onClick={() => {
              if (confirm("この学習項目と関係を削除しますか？")) void onDelete();
            }}
          >
            学習項目を削除
          </button>
        </div>
      </details>
    </form>
  );
}
