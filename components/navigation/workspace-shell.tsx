import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, Outlet, useParams, useRouterState } from "@tanstack/react-router";
import { BrandMark, WorkspaceNav, type WorkspaceNavPath } from "./workspace-nav";

const SIDEBAR_STORAGE_KEY = "kakudo:sidebar-collapsed";

export type WorkspaceBreadcrumb = {
  label: string;
  to?: WorkspaceNavPath;
};

type ShellSlots = {
  titleSlot: HTMLDivElement | null;
  actionsSlot: HTMLDivElement | null;
};

const WorkspaceShellContext = createContext<ShellSlots | null>(null);

function readInitialCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function defaultTitleForPath(pathname: string): string {
  if (/\/roadmaps(\/|$)/.test(pathname)) return "学習マップ";
  if (/\/documents(\/|$)/.test(pathname)) return "ノート";
  if (/\/resources(\/|$)/.test(pathname)) return "参考資料";
  if (/\/reviews(\/|$)/.test(pathname)) return "レビュー履歴";
  return "ホーム";
}

function SidebarToggleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="2.75" y="3.5" width="14.5" height="13" rx="2.25" stroke="currentColor" strokeWidth="1.6" />
      <path d="M7.5 3.75v12.5" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

function BreadcrumbNav({
  workspaceId,
  breadcrumbs,
  className,
}: {
  workspaceId: string;
  breadcrumbs: readonly WorkspaceBreadcrumb[];
  className: string;
}) {
  return (
    <nav className={`app-breadcrumb ${className}`} aria-label="現在位置">
      {breadcrumbs.map((crumb, index) => {
        const isLast = index === breadcrumbs.length - 1;
        return (
          <span key={`${index}:${crumb.label}`} className={isLast ? "app-breadcrumb-item is-current" : "app-breadcrumb-item is-parent"}>
            {index > 0 && <span className="app-breadcrumb-sep" aria-hidden="true">/</span>}
            {crumb.to && !isLast ? (
              <Link className="app-breadcrumb-parent" to={crumb.to} params={{ workspaceId }}>
                {crumb.label}
              </Link>
            ) : (
              <span className="app-breadcrumb-current" title={crumb.label}>{crumb.label}</span>
            )}
          </span>
        );
      })}
    </nav>
  );
}

function WorkspaceShellFrame({
  workspaceId,
  fallbackTitle,
  titleSlotRef,
  actionsSlotRef,
  directBreadcrumbs,
  directActions,
  children,
}: {
  workspaceId: string;
  fallbackTitle: string;
  titleSlotRef?: (node: HTMLDivElement | null) => void;
  actionsSlotRef?: (node: HTMLDivElement | null) => void;
  directBreadcrumbs?: readonly WorkspaceBreadcrumb[];
  directActions?: ReactNode;
  children: ReactNode;
}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [collapsed, setCollapsed] = useState<boolean>(readInitialCollapsed);
  const [mobileDrawer, setMobileDrawer] = useState<{ open: boolean; pathname: string }>({ open: false, pathname });
  const mobileOpen = mobileDrawer.open && mobileDrawer.pathname === pathname;
  const mobileToggleRef = useRef<HTMLButtonElement>(null);

  const closeMobile = () => setMobileDrawer({ open: false, pathname });
  const toggleMobile = () => setMobileDrawer((current) => ({
    open: !(current.open && current.pathname === pathname),
    pathname,
  }));

  useEffect(() => {
    if (!mobileOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileDrawer((current) => ({ open: false, pathname: current.pathname }));
        mobileToggleRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "true" : "false");
      } catch {
        /* Display preference only. */
      }
      return next;
    });
  }

  return (
    <div
      className="app-shell"
      data-sidebar-collapsed={collapsed ? "true" : "false"}
      data-mobile-open={mobileOpen ? "true" : "false"}
    >
      {mobileOpen && (
        <div
          className="app-sidebar-backdrop"
          data-testid="mobile-drawer-backdrop"
          aria-hidden="true"
          onClick={closeMobile}
        />
      )}

      <aside
        id="workspace-sidebar"
        className="app-sidebar"
        aria-label="ワークスペースナビゲーション"
        data-testid="workspace-sidebar"
      >
        <div className="app-sidebar-header">
          <Link
            className="brand-home"
            to="/workspaces/$workspaceId"
            params={{ workspaceId }}
            onClick={closeMobile}
          >
            <BrandMark />
            <span className="brand-name">Kakudo</span>
          </Link>
          <button
            type="button"
            className="app-sidebar-close"
            data-testid="mobile-drawer-close"
            aria-label="メニューを閉じる"
            onClick={() => {
              closeMobile();
              mobileToggleRef.current?.focus();
            }}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="app-sidebar-body">
          <WorkspaceNav workspaceId={workspaceId} onNavigate={closeMobile} />
        </div>
        <div className="app-sidebar-footer">
          <Link className="app-sidebar-lp-link" to="/" onClick={closeMobile}>
            Kakudo トップ
          </Link>
        </div>
      </aside>

      <div className="app-shell-main">
        <header className="app-topbar" data-testid="app-topbar">
          <div className="app-topbar-left">
            <button
              type="button"
              className="app-topbar-toggle toggle-desktop"
              data-testid="sidebar-toggle"
              aria-expanded={!collapsed}
              aria-controls="workspace-sidebar"
              aria-label={collapsed ? "サイドバーを開く" : "サイドバーを閉じる"}
              title={collapsed ? "サイドバーを開く" : "サイドバーを閉じる"}
              onClick={toggleCollapsed}
            >
              <SidebarToggleIcon />
            </button>
            <button
              ref={mobileToggleRef}
              type="button"
              className="app-topbar-toggle toggle-mobile"
              data-testid="mobile-menu-toggle"
              aria-expanded={mobileOpen}
              aria-controls="workspace-sidebar"
              aria-label="メニューを開く"
              title="メニューを開く"
              onClick={toggleMobile}
            >
              <MenuIcon />
            </button>
            {collapsed && (
              <Link
                className="app-topbar-brand-compact"
                to="/workspaces/$workspaceId"
                params={{ workspaceId }}
                aria-label="Kakudo ホーム"
              >
                <BrandMark />
              </Link>
            )}
            <div className="app-topbar-title" ref={titleSlotRef}>
              {directBreadcrumbs ? (
                <BreadcrumbNav workspaceId={workspaceId} breadcrumbs={directBreadcrumbs} className="app-breadcrumb-slot" />
              ) : (
                <BreadcrumbNav workspaceId={workspaceId} breadcrumbs={[{ label: fallbackTitle }]} className="app-breadcrumb-fallback" />
              )}
            </div>
          </div>
          <div className="app-topbar-actions" ref={actionsSlotRef}>
            {directActions}
          </div>
        </header>

        <div className="app-shell-content">
          {children}
        </div>
      </div>
    </div>
  );
}

/** Persistent workspace layout mounted once for all /workspaces/$workspaceId/* routes. */
export function WorkspaceShellLayout() {
  const { workspaceId = "default" } = useParams({ strict: false });
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [titleSlot, setTitleSlot] = useState<HTMLDivElement | null>(null);
  const [actionsSlot, setActionsSlot] = useState<HTMLDivElement | null>(null);

  return (
    <WorkspaceShellContext.Provider value={{ titleSlot, actionsSlot }}>
      <WorkspaceShellFrame
        workspaceId={workspaceId}
        fallbackTitle={defaultTitleForPath(pathname)}
        titleSlotRef={setTitleSlot}
        actionsSlotRef={setActionsSlot}
      >
        <Outlet />
      </WorkspaceShellFrame>
    </WorkspaceShellContext.Provider>
  );
}

/** Page-level shell wrapper that populates the unified topbar breadcrumb and actions slots. */
export function WorkspaceShell({
  workspaceId,
  breadcrumbs,
  actions,
  children,
}: {
  workspaceId: string;
  breadcrumbs: readonly WorkspaceBreadcrumb[];
  actions?: ReactNode;
  children: ReactNode;
}) {
  const slots = useContext(WorkspaceShellContext);

  if (!slots) {
    return (
      <WorkspaceShellFrame
        workspaceId={workspaceId}
        fallbackTitle={breadcrumbs[0]?.label ?? "ホーム"}
        directBreadcrumbs={breadcrumbs}
        directActions={actions}
      >
        {children}
      </WorkspaceShellFrame>
    );
  }

  return (
    <>
      {slots.titleSlot && createPortal(
        <BreadcrumbNav workspaceId={workspaceId} breadcrumbs={breadcrumbs} className="app-breadcrumb-slot" />,
        slots.titleSlot,
      )}
      {slots.actionsSlot && actions !== undefined && createPortal(actions, slots.actionsSlot)}
      {children}
    </>
  );
}
