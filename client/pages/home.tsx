import { Link } from "@tanstack/react-router";
import { BrandMark } from "../../components/navigation/workspace-nav";

export default function Home() {
  return (
    <div className="landing-shell">
      <header className="site-header">
        <div className="site-header-inner">
          <div className="wordmark">
            <BrandMark />
            <span className="brand-name">Kakudo</span>
          </div>
          <span className="header-tagline">学習マップ・ノート・AIレビュー</span>
        </div>
      </header>
      <main className="landing">
        <section className="landing-hero">
          <div className="page-container landing-hero-grid">
            <div className="landing-hero-copy">
              <h1>学習マップ・ノート・<br />AIレビューを、ひとつの場所に。</h1>
              <p className="intro">トピックの依存関係をマップで整理し、Markdownノートに自分の言葉で記録。一次資料の引用とAIレビューで、事実・出典・論理・目標の達成度を検証できます。</p>
              <div className="landing-cta-row">
                <Link to="/workspaces/$workspaceId" params={{ workspaceId: "default" }} className="primary-link">ワークスペースを開く <span aria-hidden="true">→</span></Link>
              </div>
              <ul className="landing-pillars" aria-label="主な特徴">
                <li>Markdown 正本保存</li>
                <li>出典必須の引用管理</li>
                <li>AI は検証レビュー専任</li>
              </ul>
            </div>
            <div className="landing-preview" aria-hidden="true">
              <div className="preview-window">
                <div className="preview-window-bar">
                  <span className="preview-dot" /><span className="preview-dot" /><span className="preview-dot" />
                  <span className="preview-window-title">Backend Engineering — OAuth 2.0</span>
                </div>
                <div className="preview-window-body">
                  <div className="preview-map-row">
                    <span className="preview-node preview-node-done">HTTP</span>
                    <span className="preview-arrow">→</span>
                    <span className="preview-node preview-node-active">OAuth 2.0</span>
                    <span className="preview-arrow">→</span>
                    <span className="preview-node">PKCE</span>
                  </div>
                  <div className="preview-article">
                    <div className="preview-article-title">OAuth 2.0 と PKCE の設計意図</div>
                    <p>OAuth 2.0 は認証ではなく認可のための仕組み。PKCE により公開クライアントでの認可コード横取りを防ぐ。</p>
                    <div className="preview-quote">出典: RFC 7636 — Proof Key for Code Exchange</div>
                  </div>
                  <div className="preview-review-strip">
                    <span className="preview-badge-ok">✓ 学習目標 3/4 達成</span>
                    <span className="preview-badge-info">出典 2件確認済み</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
        <section className="page-container landing-body" aria-label="4つのワークスペース機能">
          <div className="landing-objects">
            <article>
              <span className="object-tag">学習マップ</span>
              <h2>トピックの順序と目標を可視化</h2>
              <p>ノードと接続で学ぶ順番を整理。学習状態や自分で設定した学習目標を項目ごとに管理できます。</p>
            </article>
            <article>
              <span className="object-tag">Markdown ノート</span>
              <h2>読みやすく書きやすい執筆体験</h2>
              <p>閲覧・編集の切り替え、プレビュー、全文検索、端末下書きを備え、正本は通常の .md ファイルとして保存されます。</p>
            </article>
            <article>
              <span className="object-tag">参考資料・引用</span>
              <h2>根拠となる一次資料と紐づけ</h2>
              <p>RFC や公式ドキュメントを登録してマップやノートに関連付け。貼り付けた引用には出典を必ず残します。</p>
            </article>
            <article>
              <span className="object-tag">AI レビュー</span>
              <h2>書き換えず、根拠と問いで検証</h2>
              <p>AI は本文を生成・上書きせず、事実・出典・論理・学習目標との対応を根拠 URL とともに提示します。</p>
            </article>
          </div>
          <footer>
            <span>Kakudo — Knowledge Workspace</span>
            <span>Markdown を書くのは人間。AI は理解を検証するレビュアー。</span>
          </footer>
        </section>
      </main>
    </div>
  );
}
