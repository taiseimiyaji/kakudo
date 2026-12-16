import { test, expect, type Page } from "@playwright/test";
import { openMapTool } from "./manual-note-fixture";

const view = (page: Page) => page.locator(".react-flow__viewport").evaluate((element) => (element as HTMLElement).style.transform);

async function labelsAreDistinct(page: Page) {
  await page.locator(".flow-canvas").scrollIntoViewIfNeeded();
  const labels = await page.locator(".parallel-edge-label").evaluateAll((elements) =>
    elements.map((e) => {
      const r = e.getBoundingClientRect();
      return { id: e.getAttribute("data-edge-label"), text: e.getAttribute("aria-label"), x: r.x, y: r.y, width: r.width, height: r.height };
    }),
  );
  expect(labels.length).toBeGreaterThan(1);
  for (const [i, a] of labels.entries()) {
    for (const b of labels.slice(i + 1)) {
      const overlaps = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      expect(overlaps).toBe(false);
    }
  }
  return labels;
}

for (const direction of ["LR", "TB"] as const) {
  test(`parallel relations in ${direction} auto-layout stay distinct without overlap across viewport widths`, async ({ page, request }) => {
    await page.setViewportSize({ width: 1280, height: 1000 });
    const { roadmap } = await (await request.post("/api/roadmaps", { data: { title: `並行ラベル ${direction}` } })).json();
    const { node: a } = await (await request.post("/api/nodes", { data: { roadmapId: roadmap.id, title: "A" } })).json();
    const { node: b } = await (await request.post("/api/nodes", { data: { roadmapId: roadmap.id, title: "B" } })).json();
    try {
      for (const [source, target, type] of [
        [a, b, "PREREQUISITE"],
        [a, b, "PARENT"],
        [a, b, "RELATED"],
        [b, a, "RELATED"],
      ] as const) {
        const res = await request.post("/api/edges", { data: { roadmapId: roadmap.id, sourceId: source.id, targetId: target.id, type } });
        expect(res.status()).toBe(201);
      }
      await page.goto(`/workspaces/default/roadmaps/${roadmap.id}`);
      await page.getByRole("button", { name: direction === "LR" ? "横（左→右）" : "縦（上→下）", exact: true }).click();
      await expect(page.locator(".parallel-edge-label")).toHaveCount(4);
      for (const width of [1280, 640, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.getByRole("button", { name: "全体を表示", exact: true }).click();
        await expect.poll(async () => (await labelsAreDistinct(page)).length).toBe(4);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      }
    } finally {
      await request.delete(`/api/roadmaps/${roadmap.id}`);
    }
  });
}

test("removing parallel relations returns to single-edge display without losing drafts or viewport", async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  const { roadmap } = await (await request.post("/api/roadmaps", { data: { title: "単一ラベルへの回帰" } })).json();
  const { node: a } = await (await request.post("/api/nodes", { data: { roadmapId: roadmap.id, title: "接続元トピック" } })).json();
  const { node: b } = await (await request.post("/api/nodes", { data: { roadmapId: roadmap.id, title: "接続先トピック" } })).json();
  const create = async (type: string) =>
    (await (await request.post("/api/edges", { data: { roadmapId: roadmap.id, sourceId: a.id, targetId: b.id, type } })).json()).edge;
  try {
    const original = await create("PREREQUISITE");
    await create("PARENT");
    await create("RELATED");
    await page.goto(`/workspaces/default/roadmaps/${roadmap.id}`);
    await expect(page.locator(".parallel-edge-label")).toHaveCount(3);
    await labelsAreDistinct(page);

    await page.locator(`.react-flow__node[data-id="${a.id}"]`).click();
    await page.getByLabel("学習目標（任意・1行1項目）").fill("保持する目標");
    await openMapTool(page, "settings");
    await page.getByLabel("マップの説明（任意）").fill("保持する説明");
    await page.getByRole("button", { name: "拡大", exact: true }).click();
    const transform = await view(page);

    const relations = page.getByRole("region", { name: "トピックの関係" });
    await relations.getByRole("button", { name: "接続先トピック との親子関係を解除" }).click();
    await expect(page.locator(".map-layout")).toHaveAttribute("aria-busy", "false");
    await relations.getByRole("button", { name: "接続先トピック との関連を解除" }).click();
    await expect(page.locator(".map-layout")).toHaveAttribute("aria-busy", "false");

    await expect(page.getByLabel("学習目標（任意・1行1項目）")).toHaveValue("保持する目標");
    await expect(page.getByLabel("マップの説明（任意）")).toHaveValue("保持する説明");
    expect(await view(page)).toBe(transform);
    await expect(page.locator(".parallel-edge-label")).toHaveCount(0);
    await expect(page.locator(".react-flow__edge-text")).toHaveCount(1);
    const current = await (await request.get(`/api/roadmaps/${roadmap.id}`)).json();
    expect(current.edges).toEqual([original]);
  } finally {
    await request.delete(`/api/roadmaps/${roadmap.id}`);
  }
});
