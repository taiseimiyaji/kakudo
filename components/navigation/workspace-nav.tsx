import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

export function BrandMark() {
  return <span className="brand-symbol" aria-hidden="true">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <path d="M3.5 3.5V12.5H12.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="11" cy="5" r="2.2" fill="currentColor" />
    </svg>
  </span>;
}

export type WorkspaceNavPath =
  | "/workspaces/$workspaceId"
  | "/workspaces/$workspaceId/roadmaps"
  | "/workspaces/$workspaceId/documents"
  | "/workspaces/$workspaceId/resources"
  | "/workspaces/$workspaceId/reviews";

function HomeIcon() {
  return (
    <svg className="nav-icon" width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M3.5 9.25L10 3.75L16.5 9.25V16a1 1 0 0 1-1 1h-3.75v-4.5h-3.5V17H4.5a1 1 0 0 1-1-1V9.25Z" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function RoadmapIcon() {
  return (
    <svg className="nav-icon" width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="5" cy="5" r="2.25" stroke="currentColor" strokeWidth="1.65" />
      <circle cx="15" cy="5.5" r="2.25" stroke="currentColor" strokeWidth="1.65" />
      <circle cx="10" cy="15" r="2.25" stroke="currentColor" strokeWidth="1.65" />
      <path d="M7.2 5.2h5.55M6.35 6.95l2.45 6.1M13.85 7.45l-2.6 5.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function NotesIcon() {
  return (
    <svg className="nav-icon" width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M5.5 3.25h6.25L15.5 7v9.75a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V4.25a1 1 0 0 1 1-1Z" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M11.5 3.5V7h3.75M7.25 10.5h5.5M7.25 13.75h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ResourcesIcon() {
  return (
    <svg className="nav-icon" width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M5.25 3.5h9.5a1 1 0 0 1 1 1V17L10 13.75 4.25 17V4.5a1 1 0 0 1 1-1Z" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ReviewsIcon() {
  return (
    <svg className="nav-icon" width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="10" cy="10" r="6.75" stroke="currentColor" strokeWidth="1.65" />
      <path d="M7.25 10.25L9.1 12.1L13 8.1" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export const WORKSPACE_NAV_ITEMS: ReadonlyArray<{ to: WorkspaceNavPath; label: string; icon: () => ReactNode }> = [
  { to: "/workspaces/$workspaceId", label: "ホーム", icon: HomeIcon },
  { to: "/workspaces/$workspaceId/roadmaps", label: "学習マップ", icon: RoadmapIcon },
  { to: "/workspaces/$workspaceId/documents", label: "ノート", icon: NotesIcon },
  { to: "/workspaces/$workspaceId/resources", label: "参考資料", icon: ResourcesIcon },
  { to: "/workspaces/$workspaceId/reviews", label: "レビュー履歴", icon: ReviewsIcon },
];

export function WorkspaceNav({ workspaceId, onNavigate }: { workspaceId: string; onNavigate?: () => void }) {
  return (
    <nav className="workspace-nav" aria-label="メインメニュー">
      {WORKSPACE_NAV_ITEMS.map(({ to, label, icon }) => (
        <Link
          key={to}
          to={to}
          params={{ workspaceId }}
          activeOptions={{ exact: to === "/workspaces/$workspaceId" }}
          activeProps={{ className: "current", "aria-current": "page" }}
          onClick={onNavigate}
        >
          {icon()}
          <span className="nav-label">{label}</span>
        </Link>
      ))}
    </nav>
  );
}
