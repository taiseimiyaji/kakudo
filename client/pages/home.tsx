import { Link } from "@tanstack/react-router";

export default function Home() {
  return (
    <main className="landing">
      <header className="site-header">
        <div className="site-header-inner">
          <div className="wordmark">
            <span className="brand-symbol" aria-hidden="true">角</span>
            <span className="brand-name">Kakudo</span>
            <span className="badge">試作版</span>
          </div>
          <span className="header-tagline">書いて、辿って、確かめる。</span>
        </div>
      </header>
      <section className="landing-hero">
        <div className="page-container">
          <p className="eyebrow">自分の言葉で、理解を育てる。</p>
          <h1>書いて、辿って、<br />確かめる。</h1>
          <p className="intro">自分の言葉で書く。資料へ戻る。理解を確かめる。<br />あなたの思考を積み重ねる、学習のワークスペース。</p>
          <Link to="/workspaces/$workspaceId" params={{ workspaceId: "default" }} className="primary-link">ワークスペースを開く <span aria-hidden="true">↗</span></Link>
        </div>
      </section>
      <div className="page-container landing-body">
        <div className="principles">
          <article><span>01 / 書く</span><h2>自分の言葉で。</h2><p>学んだことをMarkdownに書き、理解を形にする。</p></article>
          <article><span>02 / 辿る</span><h2>根拠を辿る。</h2><p>知識と参考資料をつなぎ、出典へ戻る。</p></article>
          <article><span>03 / 確かめる</span><h2>考えて、確かめる。</h2><p>AIは問題点と根拠を提示する。判断と修正はあなた自身で。</p></article>
        </div>
        <footer>カクドー / 学びのワークスペース <span>AIは答えを書くのではなく、理解を確かめるパートナーです。</span></footer>
      </div>
    </main>
  );
}
