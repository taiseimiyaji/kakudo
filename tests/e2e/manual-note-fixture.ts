import { test as base, expect, type Page } from "@playwright/test";

// Existing manual-save regressions deliberately keep their unsaved draft until
// an explicit save/quote. Control only the new autosave interval; review polling
// and every other browser timer continue normally. Autosave specs use base test.
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.addInitScript(() => {
      const interval = window.setInterval.bind(window);
      window.setInterval = ((handler: TimerHandler, delay?: number, ...args: unknown[]) => interval(handler, delay === 1000 ? 3_600_000 : delay, ...args)) as typeof window.setInterval;
    });
    await use(context);
  },
});
export { expect };
export type NoteSidebarTab = "review" | "goals" | "resources";
export async function selectNoteTab(page: Page, tab: NoteSidebarTab) {
  const button = page.locator(`#tab-${tab}`);
  await button.waitFor({ state: "visible" });
  if (await button.getAttribute("aria-selected") !== "true") await button.click();
}
export async function openMapSwitcher(page: Page) {
  const switcher = page.locator(".map-switcher");
  await switcher.waitFor({ state: "visible" });
  if (await switcher.getAttribute("open") === null) await switcher.locator(":scope > summary").click();
}
export async function openMapTool(page: Page, tool: "add-node" | "connections" | "settings" | "new-map") {
  if (tool === "new-map") {
    const switcher = page.locator(".map-switcher");
    if (await switcher.count()) {
      await openMapSwitcher(page);
      const createBtn = page.getByRole("button", { name: "+ 新しいマップを作成", exact: true });
      if (await page.locator('[aria-label="新しいマップの作成"]').count() === 0) await createBtn.click();
    }
    return;
  }
  const button = tool === "add-node"
    ? page.getByRole("button", { name: "+ 項目を追加", exact: true })
    : tool === "connections"
    ? page.getByRole("button", { name: /^接続 \(/ })
    : page.getByRole("button", { name: "マップ設定", exact: true });
  await button.waitFor({ state: "visible" });
  if (await button.getAttribute("aria-expanded") !== "true") await button.click();
}
export async function openNodeAdvanced(page: Page) {
  const details = page.locator("details.inspector-advanced");
  await details.waitFor({ state: "visible" });
  if (await details.getAttribute("open") === null) await details.locator(":scope > summary").click();
}
export async function openWorkspaceNav(page: Page) {
  const mobileToggle = page.locator('[data-testid="mobile-menu-toggle"]');
  if (await mobileToggle.isVisible()) {
    if (await mobileToggle.getAttribute("aria-expanded") !== "true") await mobileToggle.click();
    return;
  }
  const desktopToggle = page.locator('[data-testid="sidebar-toggle"]');
  if (await desktopToggle.isVisible() && await desktopToggle.getAttribute("aria-expanded") !== "true") {
    await desktopToggle.click();
  }
}
export async function openNotePanels(page: Page, tab?: NoteSidebarTab) {
  // Wait for note panels to mount and optionally switch the sidebar tab.
  if (!/\/documents\/[^/]+$/.test(new URL(page.url()).pathname)) return;
  await page.locator("[data-note-panel=goals]").waitFor({ state: "attached" });
  if (tab) await selectNoteTab(page, tab);
}
export async function editNote(page: Page, tab?: NoteSidebarTab) {
  await page.getByRole("button", { name: "編集", exact: true }).click();
  await openNotePanels(page, tab);
}
