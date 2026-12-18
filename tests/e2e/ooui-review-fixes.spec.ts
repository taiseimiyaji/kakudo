import { expect, test } from "./manual-note-fixture";
import { openMapSwitcher, openMapTool, openNodeAdvanced } from "./manual-note-fixture";

test("saved map settings closes via topbar toggle and switches cleanly to other tools", async ({ page, request }) => {
  const { roadmap } = await (await request.post("/api/roadmaps", { data: { title: `設定トグル ${Date.now()}` } })).json();
  try {
    await page.goto(`/workspaces/default/roadmaps/${roadmap.id}`);
    const settingsBtn = page.getByRole("button", { name: "マップ設定", exact: true });
    const settingsDrawer = page.locator('section[aria-label="マップ設定"]');
    await openMapTool(page, "settings");
    await page.getByLabel("マップ名（必須）", { exact: true }).fill(`${roadmap.title} 更新1`);
    await page.getByRole("button", { name: "マップを保存", exact: true }).click();
    await expect(settingsDrawer.getByText("保存しました", { exact: true })).toBeVisible();

    await settingsBtn.click();
    await expect(settingsBtn).toHaveAttribute("aria-expanded", "false");
    await expect(settingsDrawer).toHaveCount(0);

    await openMapTool(page, "settings");
    await page.getByLabel("マップ名（必須）", { exact: true }).fill(`${roadmap.title} 更新2`);
    await page.getByRole("button", { name: "マップを保存", exact: true }).click();
    await expect(settingsDrawer.getByText("保存しました", { exact: true })).toBeVisible();

    await openMapTool(page, "new-map");
    await expect(settingsDrawer).toHaveCount(0);
    await expect(page.locator('section[aria-label="新しいマップの作成"]')).toBeVisible();
  } finally {
    await request.delete(`/api/roadmaps/${roadmap.id}`);
  }
});

test("clicking new map inside map-switcher closes the dropdown without covering the form", async ({ page, request }) => {
  const { roadmap } = await (await request.post("/api/roadmaps", { data: { title: `切替閉じ ${Date.now()}` } })).json();
  try {
    await page.goto(`/workspaces/default/roadmaps/${roadmap.id}`);
    await openMapSwitcher(page);
    const switcher = page.locator("details.map-switcher");
    await expect(switcher).toHaveAttribute("open", "");
    await page.getByRole("button", { name: "+ 新しいマップを作成", exact: true }).click();
    await expect(switcher).not.toHaveAttribute("open", "");
    const drawer = page.locator('section[aria-label="新しいマップの作成"]');
    await expect(drawer).toBeVisible();
    const input = drawer.getByLabel("新しいマップ（必須）");
    await input.click();
    await input.fill("重ならない入力確認");
    await expect(input).toHaveValue("重ならない入力確認");
  } finally {
    await request.delete(`/api/roadmaps/${roadmap.id}`);
  }
});

for (const route of ["/workspaces/default/documents", "/workspaces/default"] as const) {
  test(`quick note create on ${route} uses creation recovery, hides raw Zod errors, and ignores late unmount navigation`, async ({ page, request }) => {
    const createdIds: string[] = [];
    let mode: "unknown409" | "malformed" | "hold" = "unknown409";
    let posts = 0;
    let held = false;
    let delivered = false;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const unknownTitle = `不明作成 ${route.endsWith("documents") ? "一覧" : "ホーム"} ${Date.now()}`;
    const lateTitle = `遷移後完了 ${route.endsWith("documents") ? "一覧" : "ホーム"} ${Date.now()}`;

    await page.route("**/api/documents?*", async (routeHandler) => {
      if (routeHandler.request().method() !== "POST") return routeHandler.continue();
      posts++;
      if (mode === "unknown409") {
        const res = await routeHandler.fetch();
        if (res.ok()) {
          const data = await res.json();
          if (data.document?.id) createdIds.push(data.document.id);
        }
        return routeHandler.fulfill({ status: 409, json: { code: "DOCUMENT_CREATE_OUTCOME_UNKNOWN", error: "unknown" } });
      }
      if (mode === "malformed") {
        return routeHandler.fulfill({ status: 201, json: { document: { broken: true } } });
      }
      const res = await routeHandler.fetch();
      if (res.ok()) {
        const data = await res.json();
        if (data.document?.id) createdIds.push(data.document.id);
      }
      held = true;
      await gate;
      await routeHandler.fulfill({ response: res }).catch(() => {});
      delivered = true;
    });

    try {
      await page.goto(route);
      await page.getByRole("button", { name: "+ 新しいノート", exact: true }).click();
      const input = page.getByLabel("新しいノート名");
      await input.fill(unknownTitle);
      await page.getByRole("button", { name: "作成して編集", exact: true }).click();

      const recovery = page.getByRole("region", { name: "ノートの作成結果の確認", exact: true });
      await expect(recovery).toBeVisible();
      await expect(page.getByRole("button", { name: "作成して編集", exact: true })).toBeDisabled();
      await expect(page.getByRole("button", { name: "閉じる", exact: true })).toBeDisabled();

      let warned = false;
      page.once("dialog", async (dialog) => { warned = true; await dialog.dismiss(); });
      await page.getByRole("navigation", { name: "メインメニュー" }).getByRole("link", { name: "参考資料", exact: true }).click();
      expect(warned).toBe(true);
      await expect(page).toHaveURL(new RegExp(`${route}$`));

      await recovery.getByRole("button", { name: "作成済みのノートを確認", exact: true }).click();
      await expect(recovery.getByRole("link", { name: unknownTitle, exact: true })).toBeVisible();
      page.once("dialog", (dialog) => dialog.accept());
      await recovery.getByRole("button", { name: "一覧を確認しました。新しく作成", exact: true }).click();
      await expect(recovery).toHaveCount(0);

      // Malformed response enters recovery instead of leaking raw Zod JSON into role="alert".
      mode = "malformed";
      await input.fill(`不正応答 ${Date.now()}`);
      await page.getByRole("button", { name: "作成して編集", exact: true }).click();
      await expect(recovery).toBeVisible();
      await expect(page.locator('[role="alert"]')).not.toContainText("invalid_type");
      await recovery.getByRole("button", { name: "作成済みのノートを確認", exact: true }).click();
      page.once("dialog", (dialog) => dialog.accept());
      await recovery.getByRole("button", { name: "一覧を確認しました。新しく作成", exact: true }).click();
      await expect(recovery).toHaveCount(0);

      // Leaving while a create request is in flight must not pull the user back on late completion.
      mode = "hold";
      await input.fill(lateTitle);
      await page.getByRole("button", { name: "作成して編集", exact: true }).click();
      await expect.poll(() => held).toBe(true);
      page.once("dialog", (dialog) => dialog.accept());
      await page.getByRole("navigation", { name: "メインメニュー" }).getByRole("link", { name: "参考資料", exact: true }).click();
      await expect(page).toHaveURL(/\/workspaces\/default\/resources$/);
      release();
      await expect.poll(() => delivered).toBe(true);
      await page.waitForTimeout(150);
      await expect(page).toHaveURL(/\/workspaces\/default\/resources$/);
      expect(posts).toBe(3);
    } finally {
      release();
      await page.unrouteAll({ behavior: "wait" });
      for (const id of createdIds) await request.delete(`/api/documents/${id}`);
    }
  });
}

test("workspace home shows partial-load notice with retry when one collection fails", async ({ page }) => {
  let failReviews = true;
  await page.route("**/api/reviews?*", (route) =>
    failReviews ? route.fulfill({ status: 500, json: { error: "failed" } }) : route.continue(),
  );
  try {
    await page.goto("/workspaces/default");
    const notice = page.locator(".partial-load-notice");
    await expect(notice).toBeVisible();
    await expect(notice).toContainText("レビュー履歴");
    failReviews = false;
    await notice.getByRole("button", { name: "再読み込み", exact: true }).click();
    await expect(notice).toHaveCount(0);
  } finally {
    await page.unrouteAll({ behavior: "wait" });
  }
});

test("invalid hidden guiding questions auto-opens inspector advanced details", async ({ page, request }) => {
  const { roadmap } = await (await request.post("/api/roadmaps", { data: { title: `詳細自動展開 ${Date.now()}` } })).json();
  const { node } = await (await request.post("/api/nodes", { data: { roadmapId: roadmap.id, title: "詳細検証ノード" } })).json();
  try {
    await page.goto(`/workspaces/default/roadmaps/${roadmap.id}?nodeId=${node.id}`);
    await openNodeAdvanced(page);
    await page.getByLabel("考えるための問い（任意・1行1項目）").fill(Array.from({ length: 101 }, (_, i) => `問い ${i}`).join("\n"));
    const advanced = page.locator("details.inspector-advanced");
    await advanced.locator(":scope > summary").click();
    await expect(advanced).not.toHaveAttribute("open", "");
    await page.getByRole("button", { name: "学習項目を保存", exact: true }).click();
    await expect(advanced).toHaveAttribute("open", "");
  } finally {
    await request.delete(`/api/roadmaps/${roadmap.id}`);
  }
});

test("document sidebar tabs support arrow navigation and error header renders outside main", async ({ page, request }) => {
  const { document } = await (await request.post("/api/documents", { data: { title: "タブ操作確認", content: "本文" } })).json();
  try {
    await page.goto(`/workspaces/default/documents/${document.id}`);
    const reviewTab = page.locator("#tab-review");
    const goalsTab = page.locator("#tab-goals");
    const resourcesTab = page.locator("#tab-resources");
    await reviewTab.focus();
    await page.keyboard.press("ArrowRight");
    await expect(goalsTab).toBeFocused();
    await expect(goalsTab).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowRight");
    await expect(resourcesTab).toBeFocused();
    await expect(resourcesTab).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowLeft");
    await expect(goalsTab).toBeFocused();
    await expect(goalsTab).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Home");
    await expect(reviewTab).toBeFocused();
    await expect(reviewTab).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("End");
    await expect(resourcesTab).toBeFocused();
    await expect(resourcesTab).toHaveAttribute("aria-selected", "true");

    await page.goto("/workspaces/default/documents/00000000-0000-4000-8000-000000000000");
    await expect(page.getByRole("heading", { name: "ノートを開けません", exact: true })).toBeVisible();
    await expect(page.locator("header.site-header")).toHaveCount(1);
    await expect(page.locator("main header.site-header")).toHaveCount(0);
  } finally {
    await request.delete(`/api/documents/${document.id}`);
  }
});
