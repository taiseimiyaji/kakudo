import { test, expect, type Page } from "@playwright/test";
import { openMapSwitcher, openMapTool, openNodeAdvanced } from "./manual-note-fixture";

const viewport = (page: Page) => page.locator(".react-flow__viewport").evaluate((element) => (element as HTMLElement).style.transform);
const idle = (page: Page) => expect(page.locator(".map-layout")).toHaveAttribute("aria-busy", "false");

test("large map retains viewport, selection, drafts and scroll across edits and failures", async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { roadmap } = await (await request.post("/api/roadmaps", { data: { title: `Context ${Date.now()}` } })).json();
  const { roadmap: other } = await (await request.post("/api/roadmaps", { data: { title: `Other ${Date.now()}` } })).json();
  const nodes: { id: string; title: string }[] = [];
  try {
    for (let i = 0; i < 24; i++) {
      nodes.push((await (await request.post("/api/nodes", { data: { roadmapId: roadmap.id, title: `学習項目 ${String(i).padStart(2, "0")}` } })).json()).node);
    }
    await request.post("/api/nodes", { data: { roadmapId: other.id, title: "別のマップの項目" } });
    await page.goto(`/workspaces/default/roadmaps/${roadmap.id}`);
    await expect(page.locator(".learning-card")).toHaveCount(24);
    const fitted = await viewport(page);
    await page.getByRole("button", { name: "拡大", exact: true }).click();
    await page.getByRole("button", { name: "拡大", exact: true }).click();
    await expect.poll(() => viewport(page)).not.toBe(fitted);

    // Pan using the background.
    const canvas = (await page.locator(".flow-canvas").boundingBox())!;
    await page.mouse.move(canvas.x + 15, canvas.y + 15);
    await page.mouse.down();
    await page.mouse.move(canvas.x + 45, canvas.y + 40, { steps: 8 });
    await page.mouse.up();
    const view = await viewport(page);

    const node = nodes[8];
    await page.locator(`.react-flow__node[data-id="${node.id}"]`).click();
    await openNodeAdvanced(page);
    await openMapTool(page, "settings");
    await page.getByLabel("学習目標（任意・1行1項目）").fill("編集中の目標を保持する");
    await page.getByLabel("マップの説明（任意）").fill("編集中のマップ説明");
    const relations = page.getByRole("region", { name: "トピックの関係" });
    for (let i = 0; i < 3; i++) {
      await relations.getByRole("button", { name: "+ 次のトピックを追加" }).click();
      await relations.getByLabel("追加するトピックを絞り込み").fill(nodes[9 + i].title);
      await relations.getByRole("button", { name: new RegExp(nodes[9 + i].title) }).click();
      await expect(relations.locator(".relation-chip")).toHaveCount(i + 1);
      await expect.poll(() => viewport(page)).toBe(view);
      await expect(page.locator(`.react-flow__node[data-id="${node.id}"]`)).toHaveClass(/selected/);
      await expect(page.getByLabel("学習目標（任意・1行1項目）")).toHaveValue("編集中の目標を保持する");
    }

    await page.locator(".node-details").evaluate((element) => { element.scrollTop = 120; });
    const scroll = await page.locator(".node-details").evaluate((element) => element.scrollTop);
    expect(scroll).toBeGreaterThan(0);

    await page.getByRole("button", { name: "マップを保存", exact: true }).click();
    await idle(page);
    await expect.poll(() => viewport(page)).toBe(view);
    await expect(page.getByLabel("学習目標（任意・1行1項目）")).toHaveValue("編集中の目標を保持する");
    await expect.poll(() => page.locator(".node-details").evaluate((element) => element.scrollTop)).toBe(scroll);
    await page.locator('[aria-label="マップ設定"]').getByRole("button", { name: "閉じる", exact: true }).click();

    await page.getByLabel("登録済み資料").selectOption({ label: "RFC 6749" });
    await page.getByRole("button", { name: "資料を関連付け", exact: true }).click();
    await expect(page.locator(`.react-flow__node[data-id="${node.id}"]`)).toContainText("資料 1");
    await expect.poll(() => viewport(page)).toBe(view);
    await expect(page.getByLabel("学習目標（任意・1行1項目）")).toHaveValue("編集中の目標を保持する");

    // Failed node save enters recovery without losing edits or viewport.
    await page.route(`**/api/nodes/${node.id}?*`, async (route) => {
      if (route.request().method() === "PATCH") await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "保存失敗のテスト" }) });
      else await route.continue();
    });
    await page.getByRole("button", { name: "学習項目を保存", exact: true }).click();
    await idle(page);
    await expect(page.getByLabel("学習目標（任意・1行1項目）")).toHaveValue("編集中の目標を保持する");
    await expect.poll(() => viewport(page)).toBe(view);
    await page.unroute(`**/api/nodes/${node.id}?*`);

    const recovery = page.getByRole("region", { name: "マップ・項目の保存結果の確認", exact: true });
    await expect(page.getByRole("button", { name: "学習項目を保存", exact: true })).toBeDisabled();
    await recovery.getByRole("button", { name: "現在の保存済み内容を確認", exact: true }).click();
    await expect(recovery.getByRole("region", { name: "確認した保存済み内容", exact: true })).toBeVisible();
    page.once("dialog", (dialog) => dialog.accept());
    await recovery.getByRole("button", { name: "保存済み内容を確認しました。保存を再開", exact: true }).click();
    await page.getByRole("button", { name: "学習項目を保存", exact: true }).click();
    await idle(page);
    await expect.poll(() => viewport(page)).toBe(view);

    await page.getByRole("button", { name: "全体を表示", exact: true }).click();
    await expect.poll(() => viewport(page)).not.toBe(view);
    for (const width of [1440, 1024, 768, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.getByRole("button", { name: "全体を表示", exact: true }).click();
      await page.screenshot({ path: testInfo.outputPath(`map-${width}.png`), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }

    await page.setViewportSize({ width: 1440, height: 1000 });
    await openMapSwitcher(page);
    await page.getByRole("link", { name: other.title, exact: true }).click();
    await expect(page.locator(".learning-card")).toHaveCount(1);
    await expect(page.locator(".learning-card")).toBeInViewport();
    await expect(page.getByLabel("学習項目名（必須）", { exact: true })).toHaveCount(0);
    await expect.poll(() => viewport(page)).not.toBe(view);
    await page.goBack();
    await expect(page.locator(".learning-card")).toHaveCount(24);
    await expect.poll(() => viewport(page)).not.toBe(view);
  } finally {
    await request.delete(`/api/roadmaps/${roadmap.id}`);
    await request.delete(`/api/roadmaps/${other.id}`);
  }
});
