import { label } from "../labels";
import { WorkspaceShell } from "../../components/navigation/workspace-shell";
import { useEffect, useState } from "react";
import { Link, useParams } from "@tanstack/react-router";
import { request } from "../api";
type ReviewRow = { id: string; documentId: string; documentTitle: string; type: string; status: string; provider: string; createdAt: string };
export default function ReviewsPage() {
  const { workspaceId = "default" } = useParams({ strict: false });
  return <ReviewsList key={workspaceId} workspaceId={workspaceId} />;
}
function ReviewsList({ workspaceId }: { workspaceId: string }) {
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  useEffect(() => {
    let active = true;
    request<{ reviews: ReviewRow[] }>(`/reviews?workspaceId=${encodeURIComponent(workspaceId)}`).then((data) => { if (active) setReviews(data.reviews); }).catch((e) => { if (active) setError(e.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [workspaceId]);

  const visibleReviews = statusFilter === "ALL" ? reviews : reviews.filter((r) => r.status === statusFilter);
  const statuses = ["COMPLETED", "RUNNING", "QUEUED", "FAILED"].filter((s) => reviews.some((r) => r.status === s));

  return <WorkspaceShell workspaceId={workspaceId} breadcrumbs={[{ label: "レビュー履歴" }]}>
    <main className="workspace page-container page-narrow">
      <div className="collection-header">
        <div className="collection-title-group">
          <div className="collection-title-row"><h1>レビュー履歴</h1><span className="count-badge" aria-label={`${reviews.length}件`}>{reviews.length}</span></div>
          <p className="collection-subtitle">各ノートに対して実行した AI レビューの結果と根拠を振り返ります。</p>
        </div>
      </div>
      {!loading && !error && reviews.length > 0 && statuses.length > 1 && (
        <div className="filter-bar">
          <div className="filter-pills" role="group" aria-label="状態で絞り込み">
            <button type="button" className={`filter-pill${statusFilter === "ALL" ? " is-active" : ""}`} aria-pressed={statusFilter === "ALL"} onClick={() => setStatusFilter("ALL")}>すべて ({reviews.length})</button>
            {statuses.map((s) => (
              <button key={s} type="button" className={`filter-pill${statusFilter === s ? " is-active" : ""}`} aria-pressed={statusFilter === s} onClick={() => setStatusFilter(s)}>{label(s)}</button>
            ))}
          </div>
        </div>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      {loading && <p role="status" className="status-banner">レビュー履歴を読み込んでいます…</p>}
      {!loading && !error && !reviews.length && <div className="empty-state"><h2>まだレビュー履歴がありません</h2><p>ノートの画面から AI レビューを実行すると、結果がここに記録されます。</p><Link className="secondary-link" to="/workspaces/$workspaceId/documents" params={{ workspaceId }}>ノート一覧を開く →</Link></div>}
      <ul className="review-history-list">{visibleReviews.map((review) => <li key={review.id}><div className="review-history-main"><Link to="/workspaces/$workspaceId/documents/$documentId" params={{ workspaceId, documentId: review.documentId }} search={{ reviewId: review.id }}>{review.documentTitle}</Link><div className="review-history-meta"><span className="pill pill-accent">{label(review.type)}</span><span className="pill" data-status={review.status}>{label(review.status)}</span><span className="pill pill-muted">{label(review.provider)}</span><time dateTime={review.createdAt}>{new Date(review.createdAt).toLocaleString("ja-JP", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}</time></div></div></li>)}</ul>
    </main>
  </WorkspaceShell>;
}
