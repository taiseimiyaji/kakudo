import { test, expect, type Page } from "@playwright/test";
import { openMapSwitcher, openMapTool, openNodeAdvanced } from "./manual-note-fixture";

async function cardBox(page: Page, title: string) {
  const card = page.locator(".learning-card").filter({ hasText: title });
  await expect(card).toBeVisible();
  return (await card.boundingBox())!;
}

test("lightweight topic registration, relation editing, deterministic auto-layout, orientation toggle, focus path, and reload persistence", async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/workspaces/default/roadmaps");
  const title = `Browser Map ${Date.now()}`;
  await page.getByLabel("新しいマップ（必須）").fill(title);
  await page.getByRole("button", { name: "マップを作成" }).click();
  await expect(page.getByRole("heading", { name: "最初のトピックを追加して学習マップを作る" })).toBeVisible();
  const mapId = decodeURIComponent(new URL(page.url()).pathname.split("/").at(-1)!);

  try {
    // 1-step lightweight registration with Enter + inline prerequisite selector.
    const quickInput = page.getByLabel("新しい学習項目（必須）");
    await quickInput.fill("Authentication");
    await quickInput.press("Enter");
    await expect(page.getByLabel("学習項目名（必須）", { exact: true })).toHaveValue("Authentication");

    const relationSelect = page.getByLabel("前提・親トピック（任意）");
    await relationSelect.selectOption({ label: "前提: Authentication → 新規項目" });
    await quickInput.fill("OAuth");
    await quickInput.press("Enter");
    await expect(page.getByLabel("学習項目名（必須）", { exact: true })).toHaveValue("OAuth");

    await relationSelect.selectOption({ label: "前提: OAuth → 新規項目" });
    await quickInput.fill("PKCE");
    await quickInput.press("Enter");
    await expect(page.getByLabel("学習項目名（必須）", { exact: true })).toHaveValue("PKCE");

    // Add an isolated topic with no prerequisite.
    await relationSelect.selectOption("");
    await quickInput.fill("Redis");
    await quickInput.press("Enter");
    await expect(page.getByLabel("学習項目名（必須）", { exact: true })).toHaveValue("Redis");
    await expect(page.locator(".isolated-area-frame")).toBeVisible();

    // No manual X/Y inputs or manual handle dots exist.
    await openNodeAdvanced(page);
    await expect(page.getByLabel("X", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Y", { exact: true })).toHaveCount(0);
    await expect(page.locator(".connection-handle")).toHaveCount(0);

    // Add a RELATED edge from OAuth -> Redis in 2 clicks.
    await page.locator(".learning-card").filter({ hasText: "OAuth" }).click();
    const relations = page.getByRole("region", { name: "トピックの関係" });
    await relations.getByRole("button", { name: "+ 関連を追加" }).click();
    await relations.getByLabel("追加するトピックを絞り込み").fill("Red");
    await relations.getByRole("button", { name: /Redis/ }).click();
    await expect(relations.locator(".relation-chip")).toHaveCount(3);

    // Selection focus highlights upstream (Authentication), downstream (PKCE), and related (Redis).
    await expect(page.locator(".learning-card").filter({ hasText: "Authentication" })).toHaveAttribute("data-focus-role", "upstream");
    await expect(page.locator(".learning-card").filter({ hasText: "PKCE" })).toHaveAttribute("data-focus-role", "downstream");
    await expect(page.locator(".learning-card").filter({ hasText: "Redis" })).toHaveAttribute("data-focus-role", "related");
    await expect(page.locator(".canvas-focus-bar")).toContainText("前提 1 · 後続 1 · 関連 1");

    // Legend and direction-accurate labels in canvas & inspector (never inverted "先に学ぶ").
    const legend = page.getByRole("group", { name: "関係の凡例" });
    await expect(legend).toContainText("前提 → 次");
    await expect(legend).toContainText("親 → 子");
    await expect(legend).toContainText("関連");
    await expect(page.locator('.roadmap-edge-label[data-edge-type="PREREQUISITE"]').first()).toHaveText("前提 → 次");
    await expect(page.locator('.roadmap-edge-label[data-edge-type="RELATED"]').first()).toHaveText("関連");
    await expect(page.locator('.react-flow__edge.edge-prerequisite .react-flow__edge-path').first()).toHaveAttribute("marker-end", /kakudo-arrow-prereq-/);
    await expect(page.locator('.react-flow__edge.edge-related .react-flow__edge-path').first()).toHaveAttribute("marker-start", /kakudo-dot-related-/);
    await expect(page.locator('.react-flow__edge.edge-related .react-flow__edge-path').first()).toHaveAttribute("marker-end", /kakudo-dot-related-/);
    await expect(relations.locator('[data-relation-role="incoming"]')).toContainText("前提");
    await expect(relations.locator('[data-relation-role="outgoing"]')).toContainText("次のステップ");
    await expect(relations.locator('[data-relation-role="outgoing"]')).not.toContainText("先に学ぶ");

    // Verify LR auto-layout order: Authentication.x < OAuth.x < PKCE.x.
    await page.getByRole("button", { name: "全体を表示", exact: true }).click();
    await page.waitForTimeout(260);
    const authLR = await cardBox(page, "Authentication");
    const oauthLR = await cardBox(page, "OAuth");
    const pkceLR = await cardBox(page, "PKCE");
    expect(authLR.x).toBeLessThan(oauthLR.x);
    expect(oauthLR.x).toBeLessThan(pkceLR.x);

    // Switch to TB (top-to-bottom) flow and verify vertical rank order and downward labels.
    await page.getByRole("button", { name: "縦（上→下）", exact: true }).click();
    await expect(page.locator(".flow-canvas")).toHaveAttribute("data-layout-direction", "TB");
    await expect(page.locator('.roadmap-edge-label[data-edge-type="PREREQUISITE"]').first()).toHaveText("前提 ↓ 次");
    await page.waitForTimeout(300);
    const authTB = await cardBox(page, "Authentication");
    const oauthTB = await cardBox(page, "OAuth");
    const pkceTB = await cardBox(page, "PKCE");
    expect(authTB.y).toBeLessThan(oauthTB.y);
    expect(oauthTB.y).toBeLessThan(pkceTB.y);

    // Drag attempt does not move the node in graph coordinates or emit position PATCH.
    let patches = 0;
    page.on("request", (req) => {
      if (req.method() === "PATCH" && req.url().includes("/api/nodes/")) patches++;
    });
    const oauthNode = page.locator(".react-flow__node").filter({ hasText: "OAuth" });
    const beforeTransform = await oauthNode.evaluate((el) => (el as HTMLElement).style.transform);
    const beforeDrag = await cardBox(page, "OAuth");
    await page.mouse.move(beforeDrag.x + beforeDrag.width / 2, beforeDrag.y + 20);
    await page.mouse.down();
    await page.mouse.move(beforeDrag.x + beforeDrag.width / 2 + 80, beforeDrag.y + 60, { steps: 8 });
    await page.mouse.up();
    const afterTransform = await oauthNode.evaluate((el) => (el as HTMLElement).style.transform);
    expect(afterTransform).toBe(beforeTransform);
    expect(patches).toBe(0);

    // Cycle prevention in UI: PKCE cannot add Authentication or OAuth as next topic.
    await page.locator(".learning-card").filter({ hasText: "PKCE" }).click();
    await relations.getByRole("button", { name: "+ 次のトピックを追加" }).click();
    const picker = relations.getByRole("region", { name: "追加するトピックを選択" });
    await expect(picker.getByRole("button", { name: /Authentication/ })).toHaveCount(0);
    await expect(picker.getByRole("button", { name: /OAuth/ })).toHaveCount(0);
    await expect(picker.getByRole("button", { name: /Redis/ })).toHaveCount(1);

    // Mark Authentication LEARNED -> OAuth becomes a next-study candidate.
    await page.locator(".learning-card").filter({ hasText: "Authentication" }).click();
    await page.getByLabel("学習状態").selectOption("LEARNED");
    await page.getByRole("button", { name: "学習項目を保存" }).click();
    await expect(page.locator(".learning-card").filter({ hasText: "OAuth" })).toHaveAttribute("data-next-candidate", "true");

    // Edit OAuth objectives & questions and verify reload persistence.
    await page.locator(".learning-card").filter({ hasText: "OAuth" }).click();
    await openNodeAdvanced(page);
    await page.getByLabel("学習状態").selectOption("LEARNING");
    await page.getByLabel("学習目標（任意・1行1項目）").fill("OAuthとAuthenticationを区別する");
    await page.getByLabel("考えるための問い（任意・1行1項目）").fill("誰が誰に権限を渡す？");
    await page.getByRole("button", { name: "学習項目を保存" }).click();
    await expect(page.locator(".learning-card").filter({ hasText: "OAuth" })).toContainText("学習中");

    await page.reload();
    await page.locator(".learning-card").filter({ hasText: "OAuth" }).click();
    await openNodeAdvanced(page);
    await expect(page.getByLabel("学習状態")).toHaveValue("LEARNING");
    await expect(page.getByLabel("学習目標（任意・1行1項目）")).toHaveValue("OAuthとAuthenticationを区別する");
    await expect(page.getByLabel("考えるための問い（任意・1行1項目）")).toHaveValue("誰が誰に権限を渡す？");
    await expect(relations.locator(".relation-chip")).toHaveCount(3);

    // Remove a relation with 1 click.
    await relations.getByRole("button", { name: "Redis との関連を解除" }).click();
    await expect(relations.locator(".relation-chip")).toHaveCount(2);

    // Delete node, rename map, and delete map.
    page.on("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "学習項目を削除", exact: true }).click();
    await expect(page.locator(".learning-card").filter({ hasText: "OAuth" })).toHaveCount(0);

    await openMapTool(page, "settings");
    await page.getByLabel("マップ名（必須）", { exact: true }).fill(`${title} edited`);
    await page.getByRole("button", { name: "マップを保存" }).click();
    await openMapSwitcher(page);
    await expect(page.getByRole("link", { name: `${title} edited`, exact: true })).toBeVisible();
    await page.getByRole("button", { name: "マップを削除" }).click();
    await expect(page.getByRole("link", { name: `${title} edited`, exact: true })).toHaveCount(0);
  } finally {
    await request.delete(`/api/roadmaps/${encodeURIComponent(mapId)}`).catch(() => {});
  }
});
