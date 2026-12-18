import { test, expect, type Page, type Locator } from "@playwright/test";
import { openMapTool } from "./manual-note-fixture";

const card = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);
async function focus(item: Locator) {
  await expect(item).toBeVisible();
  await item.focus();
  await expect(item).toBeFocused();
}
const title = (page: Page) => page.getByLabel("学習項目名（必須）", { exact: true });
async function position(page: Page, id: string) {
  return card(page, id).evaluate((e) => (e as HTMLElement).style.transform);
}

for (const width of [1280, 390]) {
  test(`node keyboard selects and clears details at ${width}px without manual arrow movement`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 1000 });
    const { roadmap } = await (await request.post("/api/roadmaps", { data: { title: `キーボード ${width}` } })).json();
    const { node } = await (await request.post("/api/nodes", { data: { roadmapId: roadmap.id, title: "人間が選んだ学習項目" } })).json();
    let patches = 0;
    page.on("request", (r) => {
      if (r.method() === "PATCH" && r.url().includes(`/api/nodes/${node.id}?`)) patches++;
    });
    try {
      await page.goto(`/workspaces/default/roadmaps/${roadmap.id}`);
      const item = card(page, node.id);
      const initialPos = await position(page, node.id);
      await focus(item);
      await item.press("Enter");
      await expect(title(page)).toHaveValue(node.title);
      await expect(item).toHaveClass(/selected/);

      // Arrow keys do not reposition nodes or send PATCH requests in auto-layout mode.
      await focus(item);
      for (const key of ["ArrowRight", "ArrowDown", "Shift+ArrowLeft", "ArrowUp"]) {
        await item.press(key);
      }
      expect(await position(page, node.id)).toBe(initialPos);
      expect(patches).toBe(0);

      await item.press("Escape");
      await expect(title(page)).toHaveCount(0);
      await expect(item).not.toHaveClass(/selected/);

      await focus(item);
      await item.press(" ");
      await expect(title(page)).toHaveValue(node.title);
      await item.press("Escape");
      await expect(title(page)).toHaveCount(0);
    } finally {
      await request.delete(`/api/roadmaps/${roadmap.id}`);
    }
  });
}

test("keyboard selection and Escape use one existing guard for node and resource drafts", async ({ page, request }) => {
  const { roadmap } = await (await request.post("/api/roadmaps", { data: { title: "キーボードとdraft保護" } })).json();
  const nodes = [];
  for (const text of ["最初の項目", "別の項目"]) {
    nodes.push((await (await request.post("/api/nodes", { data: { roadmapId: roadmap.id, title: text } })).json()).node);
  }
  await request.post("/api/edges", { data: { roadmapId: roadmap.id, sourceId: nodes[0].id, targetId: nodes[1].id, type: "RELATED" } });
  let dialogs = 0;
  let accept = false;
  page.on("dialog", async (d) => {
    dialogs++;
    if (accept) await d.accept();
    else await d.dismiss();
  });
  try {
    await page.goto(`/workspaces/default/roadmaps/${roadmap.id}`);
    await focus(card(page, nodes[0].id));
    await card(page, nodes[0].id).press("Enter");
    await openMapTool(page, "settings");
    await page.getByLabel("学習目標（任意・1行1項目）").fill("人間の未保存目標");
    await page.getByLabel("資料URL（必須）").fill("https://example.com/keyboard-draft");
    await page.getByLabel("マップの説明（任意）").fill("保持するマップ説明");

    await focus(card(page, nodes[1].id));
    await card(page, nodes[1].id).press("Enter");
    expect(dialogs).toBe(1);
    await expect(title(page)).toHaveValue(nodes[0].title);

    await focus(card(page, nodes[0].id));
    await card(page, nodes[0].id).press("Escape");
    expect(dialogs).toBe(2);
    await expect(page.getByLabel("資料URL（必須）")).toHaveValue("https://example.com/keyboard-draft");

    accept = true;
    await card(page, nodes[0].id).press("Escape");
    expect(dialogs).toBe(3);
    await expect(title(page)).toHaveCount(0);

    await focus(card(page, nodes[1].id));
    await card(page, nodes[1].id).press("Enter");
    expect(dialogs).toBe(3);
    await expect(title(page)).toHaveValue(nodes[1].title);
    await expect(page.getByLabel("資料URL（必須）")).toHaveValue("");
    await expect(page.getByLabel("マップの説明（任意）")).toHaveValue("保持するマップ説明");
  } finally {
    await request.delete(`/api/roadmaps/${roadmap.id}`);
  }
});
