import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

export function WorkspaceNav({ workspaceId }: { workspaceId: string }) {
  return <nav className="workspace-nav" aria-label="メインメニュー">
    {([
      ["/workspaces/$workspaceId", "ホーム"],
      ["/workspaces/$workspaceId/roadmaps", "学習マップ"],
      ["/workspaces/$workspaceId/documents", "ノート"],
      ["/workspaces/$workspaceId/resources", "参考資料"],
      ["/workspaces/$workspaceId/reviews", "レビュー履歴"],
    ] as const).map(([to, title]) => <Link key={to} to={to} params={{ workspaceId }} activeOptions={{ exact: to === "/workspaces/$workspaceId" }} activeProps={{ className: "current", "aria-current": "page" }}>{title}</Link>)}
  </nav>;
}

export function WorkspaceHeader({ workspaceId, title, wide = false }: { workspaceId: string; title?: ReactNode; wide?: boolean }) {
  return <header className={`site-header${wide ? " site-header-wide" : ""}`}>
    <div className="site-header-inner">
      <div className="site-header-brand">
        <Link className="brand-home" to="/">
          <span className="brand-symbol" aria-hidden="true">角</span>
          <span className="brand-name">Kakudo</span>
          {!title && <span className="brand-kana">カクドー</span>}
        </Link>
        {title && <><span className="header-divider" aria-hidden="true" />{title}</>}
      </div>
      <WorkspaceNav workspaceId={workspaceId} />
    </div>
  </header>;
}
