import { label } from "../labels";
import { WorkspaceHeader } from "../../components/navigation/workspace-nav";
import { useEffect, useState } from "react";
import { Link, useParams } from "@tanstack/react-router";
import { request } from "../api";
type ReviewRow = { id: string; documentId: string; documentTitle: string; type: string; status: string; provider: string; createdAt: string };
export default function ReviewsPage() {
  const { workspaceId = "default" } = useParams({ strict: false });
  return <ReviewsList key={workspaceId} workspaceId={workspaceId} />;
}
function ReviewsList({ workspaceId }: { workspaceId: string }) { const [reviews, setReviews] = useState<ReviewRow[]>([]); const [error, setError] = useState(""); const [loading, setLoading] = useState(true);
  useEffect(() => { let active = true;  request<{ reviews: ReviewRow[] }>(`/reviews?workspaceId=${encodeURIComponent(workspaceId)}`).then((data) => { if (active) setReviews(data.reviews); }).catch((e) => { if (active) setError(e.message); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [workspaceId]);
  return <>
    <WorkspaceHeader workspaceId={workspaceId} />
    <main className="workspace page-container page-narrow">
      <div className="page-header">
        <h1>レビュー履歴</h1>
        <p className="intro">指摘と根拠を振り返り、理解の変化を確かめましょう。</p>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      {loading && <p role="status" className="status-banner">レビュー履歴を読み込んでいます…</p>}
      {!loading && !error && !reviews.length && <div className="empty-state"><h2>まだレビュー履歴がありません</h2><p>レビュー履歴はありません。ノートからレビューを始められます。</p></div>}
      <ul className="review-history-list">{reviews.map((review) => <li key={review.id}><div className="review-history-main"><Link to="/workspaces/$workspaceId/documents/$documentId" params={{ workspaceId, documentId: review.documentId }} search={{ reviewId: review.id }}>{review.documentTitle}</Link><div className="review-history-meta"><span className="pill pill-accent">{label(review.type)}</span><span className="pill" data-status={review.status}>{label(review.status)}</span><span className="pill pill-muted">{label(review.provider)}</span><time dateTime={review.createdAt}>{new Date(review.createdAt).toLocaleString()}</time></div></div></li>)}</ul>
    </main>
  </>;
}
