import { test, expect } from "@playwright/test";
import { openMapTool } from "./manual-note-fixture";

test("manage prerequisite, parent and related edges from inspector with cycle protection and responsive reflow", async ({ page, request }, testInfo) => {
  const { roadmap } = await (await request.post("/api/roadmaps", { data: { title: "自動配置と関係管理" } })).json();
  const { node: a } = await (await request.post("/api/nodes", { data: { roadmapId: roadmap.id, title: "基礎HTTP" } })).json();
  const { node: b } = await (await request.post("/api/nodes", { data: { roadmapId: roadmap.id, title: "認証設計" } })).json();
  await request.post("/api/nodes", { data: { roadmapId: roadmap.id, title: "参考セキュリティ" } });
  const edges = async () => (await (await request.get(`/api/roadmaps/${roadmap.id}`)).json()).edges;

  try {
    await page.goto(`/workspaces/default/roadmaps/${roadmap.id}`);
    // Manual handle dots and manual edge position editor are absent.
    await expect(page.locator(".connection-handle")).toHaveCount(0);
    await expect(page.getByRole("form", { name: "接続位置の編集" })).toHaveCount(0);

    await page.locator(`.react-flow__node[data-id="${a.id}"]`).click();
    await page.getByLabel("学習目標（任意・1行1項目）").fill("保持する目標");
    await openMapTool(page, "settings");
    await page.getByLabel("マップの説明（任意）").fill("保持する説明");

    const relations = page.getByRole("region", { name: "トピックの関係" });
    await relations.getByRole("button", { name: "+ 次のトピックを追加" }).click();
    await relations.getByRole("button", { name: /認証設計/ }).click();
    await expect.poll(edges).toEqual([expect.objectContaining({ sourceId: a.id, targetId: b.id, type: "PREREQUISITE" })]);
    // Unsaved node and map drafts survive relation updates.
    await expect(page.getByLabel("学習目標（任意・1行1項目）")).toHaveValue("保持する目標");
    await expect(page.getByLabel("マップの説明（任意）")).toHaveValue("保持する説明");

    // Add a RELATED link to c.
    await relations.getByRole("button", { name: "+ 関連を追加" }).click();
    await relations.getByLabel("追加するトピックを絞り込み").fill("参考");
    await relations.getByRole("button", { name: /参考セキュリティ/ }).click();
    await expect.poll(edges).toHaveLength(2);

    // Server API rejects circular prerequisite edge cleanly.
    const cycleRes = await request.post("/api/edges", {
      data: { roadmapId: roadmap.id, sourceId: b.id, targetId: a.id, type: "PREREQUISITE" },
    });
    expect(cycleRes.status()).toBe(400);
    expect(await cycleRes.json()).toMatchObject({ code: "ROADMAP_EDGE_CYCLE" });

    // Responsive check across mobile, reflow, and desktop widths.
    for (const width of [390, 640, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const outside = await relations.locator("button:visible, input:visible, select:visible").evaluateAll((elements) =>
        elements.filter((el) => {
          const r = el.getBoundingClientRect();
          return r.left < -1 || r.right > window.innerWidth + 1;
        }).length,
      );
      expect(outside).toBe(0);
      await page.screenshot({ path: testInfo.outputPath(`relations-${width}.png`), fullPage: true });
    }
  } finally {
    await request.delete(`/api/roadmaps/${roadmap.id}`);
  }
});
