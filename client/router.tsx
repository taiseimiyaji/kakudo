import { createRootRoute, createRoute, createRouter, lazyRouteComponent, Outlet } from "@tanstack/react-router";
import Home from "./pages/home";
import WorkspacePage from "./pages/workspace";
const RoadmapPage = lazyRouteComponent(() => import("./pages/roadmap"));
const DocumentPage = lazyRouteComponent(() => import("./pages/document"));
const DocumentsPage = lazyRouteComponent(() => import("./pages/documents"));
const ResourcesPage = lazyRouteComponent(() => import("./pages/resources"));
const ReviewsPage = lazyRouteComponent(() => import("./pages/reviews"));
const root = createRootRoute({ component: Outlet, notFoundComponent: () => <main className="workspace"><div className="page-container page-narrow"><div className="surface-card"><h1>ページが見つかりません</h1><p className="intro">お探しのページは移動または削除された可能性があります。</p><a className="primary-link" href="/">Kakudoへ戻る</a></div></div></main> });
const home = createRoute({ getParentRoute: () => root, path: "/", component: Home });
const workspace = createRoute({ getParentRoute: () => root, path: "/workspaces/$workspaceId", component: WorkspacePage });
const maps = createRoute({ getParentRoute: () => root, path: "/workspaces/$workspaceId/roadmaps", component: RoadmapPage });
const map = createRoute({ getParentRoute: () => root, path: "/workspaces/$workspaceId/roadmaps/$roadmapId", validateSearch: (search: Record<string, unknown>): { nodeId?: string } => ({ nodeId: typeof search.nodeId === "string" ? search.nodeId : undefined }), component: RoadmapPage });
const document = createRoute({ getParentRoute: () => root, path: "/workspaces/$workspaceId/documents/$documentId", validateSearch: (search: Record<string, unknown>): { reviewId?: string; focusNewNote?: string } => ({ reviewId: typeof search.reviewId === "string" ? search.reviewId : undefined, focusNewNote: typeof search.focusNewNote === "string" ? search.focusNewNote : undefined }), component: DocumentPage });
const documents = createRoute({ getParentRoute: () => root, path: "/workspaces/$workspaceId/documents", component: DocumentsPage });
const resources = createRoute({ getParentRoute: () => root, path: "/workspaces/$workspaceId/resources", component: ResourcesPage });
const reviews = createRoute({ getParentRoute: () => root, path: "/workspaces/$workspaceId/reviews", component: ReviewsPage });
export const router = createRouter({ routeTree: root.addChildren([home, workspace, maps, map, documents, document, resources, reviews]), scrollRestoration: true });
declare module "@tanstack/react-router" { interface Register { router: typeof router } }
