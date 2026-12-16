import { expect, test } from "@playwright/test";

const EXPECTED_NAV = ["ホーム", "学習マップ", "ノート", "参考資料", "レビュー履歴"];

test("desktop unified App Shell maintains consistent 56px topbar and sidebar across all workspace routes and states", async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const { roadmap } = await (await request.post("/api/roadmaps", { data: { title: `統一シェル検証マップ ${Date.now()}` } })).json();
  const { document } = await (await request.post("/api/documents", { data: { title: "統一シェル検証ノート", content: "# 自分のメモ\n\nApp Shell の統一確認。" } })).json();
  try {
    const routes: Array<{ path: string; activeNav: string; breadcrumbText: string }> = [
      { path: "/workspaces/default", activeNav: "ホーム", breadcrumbText: "ホーム" },
      { path: "/workspaces/default/roadmaps", activeNav: "学習マップ", breadcrumbText: "学習マップ" },
      { path: `/workspaces/default/roadmaps/${roadmap.id}`, activeNav: "学習マップ", breadcrumbText: roadmap.title },
      { path: "/workspaces/default/documents", activeNav: "ノート", breadcrumbText: "ノート" },
      { path: `/workspaces/default/documents/${document.id}`, activeNav: "ノート", breadcrumbText: "統一シェル検証ノート" },
      { path: "/workspaces/default/resources", activeNav: "参考資料", breadcrumbText: "参考資料" },
      { path: "/workspaces/default/reviews", activeNav: "レビュー履歴", breadcrumbText: "レビュー履歴" },
    ];

    const heights: number[] = [];
    for (const item of routes) {
      await page.goto(item.path);
      const topbar = page.locator("header.app-topbar");
      await expect(topbar).toHaveCount(1);
      await expect(page.locator("main header.app-topbar")).toHaveCount(0);
      await expect(page.locator("header.site-header")).toHaveCount(0);

      const sidebar = page.locator('[data-testid="workspace-sidebar"]');
      await expect(sidebar).toBeVisible();
      const sidebarBox = await sidebar.boundingBox();
      expect(sidebarBox!.width).toBeGreaterThanOrEqual(224);
      expect(sidebarBox!.width).toBeLessThanOrEqual(240);

      const nav = page.getByRole("navigation", { name: "メインメニュー" });
      await expect(nav.getByRole("link")).toHaveText(EXPECTED_NAV);
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
      await expect(nav.locator('[aria-current="page"]')).toHaveText(item.activeNav);

      await expect(topbar.locator(".app-breadcrumb-slot")).toContainText(item.breadcrumbText);

      const topbarBox = await topbar.boundingBox();
      heights.push(Math.round(topbarBox!.height));
      expect(Math.round(topbarBox!.height)).toBe(56);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }

    expect(new Set(heights).size).toBe(1);

    // Clicking sidebar Kakudo brand navigates to workspace home.
    await page.locator('[data-testid="workspace-sidebar"] .brand-home').click();
    await expect(page).toHaveURL(/\/workspaces\/default$/);

    // Note loading and error states render inside the exact same App Shell.
    let releaseRead!: () => void;
    const readGate = new Promise<void>((resolve) => { releaseRead = resolve; });
    await page.route(`**/api/documents/${document.id}?*`, async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      await readGate;
      await route.continue();
    });
    await page.goto(`/workspaces/default/documents/${document.id}`);
    await expect(page.getByText("読み込み中…")).toBeVisible();
    await expect(page.locator("header.app-topbar")).toHaveCount(1);
    await expect(page.locator('[data-testid="workspace-sidebar"]')).toBeVisible();
    expect(Math.round((await page.locator("header.app-topbar").boundingBox())!.height)).toBe(56);
    releaseRead();
    await expect(page.locator(".note-reading-title")).toHaveText("統一シェル検証ノート");
    await page.unroute(`**/api/documents/${document.id}?*`);

    await page.goto("/workspaces/default/documents/00000000-0000-4000-8000-000000000000");
    await expect(page.getByRole("heading", { name: "ノートを開けません", exact: true })).toBeVisible();
    await expect(page.locator("header.app-topbar")).toHaveCount(1);
    await expect(page.locator('[data-testid="workspace-sidebar"]')).toBeVisible();
    expect(Math.round((await page.locator("header.app-topbar").boundingBox())!.height)).toBe(56);
  } finally {
    await page.unrouteAll({ behavior: "wait" });
    await request.delete(`/api/documents/${document.id}`);
    await request.delete(`/api/roadmaps/${roadmap.id}`);
  }
});

test("desktop sidebar collapses with 1 click, persists across routes and reload, and re-expands cleanly", async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const { document } = await (await request.post("/api/documents", { data: { title: "折りたたみ検証ノート", content: "本文" } })).json();
  try {
    await page.goto("/workspaces/default");
    const shell = page.locator(".app-shell");
    const sidebar = page.locator('[data-testid="workspace-sidebar"]');
    const toggle = page.locator('[data-testid="sidebar-toggle"]');

    await expect(shell).toHaveAttribute("data-sidebar-collapsed", "false");
    await expect(sidebar).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");

    await toggle.click();
    await expect(shell).toHaveAttribute("data-sidebar-collapsed", "true");
    await expect(sidebar).toBeHidden();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator(".app-topbar-brand-compact")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("kakudo:sidebar-collapsed"))).toBe("true");

    // Stays collapsed across client-side navigation and full reload.
    await page.goto(`/workspaces/default/documents/${document.id}`);
    await expect(shell).toHaveAttribute("data-sidebar-collapsed", "true");
    await expect(sidebar).toBeHidden();
    await page.reload();
    await expect(shell).toHaveAttribute("data-sidebar-collapsed", "true");
    await expect(sidebar).toBeHidden();

    // Re-expands in 1 click.
    await toggle.click();
    await expect(shell).toHaveAttribute("data-sidebar-collapsed", "false");
    await expect(sidebar).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(await page.evaluate(() => localStorage.getItem("kakudo:sidebar-collapsed"))).toBe("false");
  } finally {
    await request.delete(`/api/documents/${document.id}`);
  }
});

test("mobile 390px uses overlay drawer with backdrop, Esc, and nav-click close and zero horizontal overflow", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { document } = await (await request.post("/api/documents", { data: { title: "モバイル検証ノート", content: "# モバイル\n\n横はみ出しゼロの確認。" } })).json();
  try {
    const routes = [
      "/workspaces/default",
      "/workspaces/default/roadmaps",
      "/workspaces/default/documents",
      `/workspaces/default/documents/${document.id}`,
      "/workspaces/default/resources",
      "/workspaces/default/reviews",
    ];

    for (const path of routes) {
      await page.goto(path);
      const topbar = page.locator("header.app-topbar");
      await expect(topbar).toBeVisible();
      expect(Math.round((await topbar.boundingBox())!.height)).toBe(56);
      await expect(page.locator('[data-testid="workspace-sidebar"]')).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }

    // Open drawer, close with Escape -> focus returns to toggle.
    const menuBtn = page.locator('[data-testid="mobile-menu-toggle"]');
    const sidebar = page.locator('[data-testid="workspace-sidebar"]');
    await menuBtn.click();
    await expect(sidebar).toBeVisible();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-mobile-open", "true");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(sidebar).toBeHidden();
    await expect(menuBtn).toBeFocused();

    // Open drawer, close with backdrop click.
    await menuBtn.click();
    await expect(sidebar).toBeVisible();
    await page.locator('[data-testid="mobile-drawer-backdrop"]').click({ position: { x: 360, y: 400 } });
    await expect(sidebar).toBeHidden();

    // Open drawer, navigate via sidebar link -> auto-closes drawer.
    await menuBtn.click();
    await expect(sidebar).toBeVisible();
    await page.getByRole("navigation", { name: "メインメニュー" }).getByRole("link", { name: "ノート", exact: true }).click();
    await expect(page).toHaveURL(/\/workspaces\/default\/documents$/);
    await expect(sidebar).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await request.delete(`/api/documents/${document.id}`);
  }
});

test("public landing page keeps independent layout without workspace sidebar", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await expect(page.locator("header.site-header")).toHaveCount(1);
  await expect(page.locator(".app-shell")).toHaveCount(0);
  await expect(page.locator('[data-testid="workspace-sidebar"]')).toHaveCount(0);
  await expect(page.getByRole("link", { name: "ワークスペースを開く" })).toBeVisible();
});
