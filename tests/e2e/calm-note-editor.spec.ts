import { expect, test } from "@playwright/test";
import type { EditorView } from "@codemirror/view";

type EditorDOM = HTMLElement & { cmTile: { root: { view: EditorView } } };

function deferred() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

test("long typing with line breaks never snaps scrollY back and keeps 0px body top shift", async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const intro = Array.from(
    { length: 24 },
    (_, i) => `## セクション ${i + 1}\n\n自分の言葉で考えたことを静かに書き留める段落 ${i + 1}。`,
  ).join("\n\n");
  const { document } = await (await request.post("/api/documents", {
    data: { title: "長文入力の安定性確認", content: intro },
  })).json();
  const path = `/api/documents/${document.id}`;

  try {
    await page.goto(`/workspaces/default/documents/${document.id}`);
    await page.getByRole("button", { name: "編集", exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Markdown本文" });
    await expect(editor).toBeVisible();

    // Measure stable top of editor container at scrollY = 0 while typing a multi-line title (CSS Grid auto-grow)
    const title = page.getByLabel("ノート名（必須）");
    await title.click();
    await title.press("ControlOrMeta+End");
    const titleHeights: number[] = [];
    for (const chunk of [" — 長いタイトルを追記して複数行へ折り返しても高さが縮まないことを確認する", " さらに書き足す"]) {
      await title.pressSequentially(chunk);
      const metrics = await title.evaluate((el) => ({
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
        scrollY: window.scrollY,
      }));
      expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight + 1);
      expect(metrics.scrollY).toBe(0);
      titleHeights.push(metrics.clientHeight);
    }
    expect(titleHeights[titleHeights.length - 1]).toBeGreaterThanOrEqual(titleHeights[0]);

    // Move to the end of the long body so the page is scrolled down
    await editor.click();
    await editor.press("ControlOrMeta+End");
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);

    const scrollSamples: number[] = [];
    const editorDocTopBefore = await editor.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    scrollSamples.push(await page.evaluate(() => window.scrollY));

    for (let i = 0; i < 6; i++) {
      await editor.press("Enter");
      await editor.press("Enter");
      await editor.pressSequentially(`追記段落 ${i + 1}：入力を続けてもスクロール位置が跳ね戻らず、落ち着いて思考を続けられる。`);
      const currentScroll = await page.evaluate(() => window.scrollY);
      scrollSamples.push(currentScroll);
    }

    // Window scroll must never unexpectedly snap back upward while appending at the end
    for (let i = 1; i < scrollSamples.length; i++) {
      expect(scrollSamples[i]).toBeGreaterThanOrEqual(scrollSamples[i - 1] - 2);
    }

    const editorDocTopAfter = await editor.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    expect(Math.abs(editorDocTopAfter - editorDocTopBefore)).toBeLessThanOrEqual(1);
  } finally {
    await request.delete(path);
  }
});

test("continuous typing through autosave preserves focus and caret selection without jumping", async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const { document } = await (await request.post("/api/documents", {
    data: { title: "フォーカスとカーソル維持", content: "最初の文。最後の文。" },
  })).json();
  const path = `/api/documents/${document.id}`;

  try {
    await page.clock.install();
    await page.goto(`/workspaces/default/documents/${document.id}`);
    await page.getByRole("button", { name: "編集", exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Markdown本文" });
    await expect(editor).toBeVisible();
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));

    // Place caret in the middle of the body (after "最初の文。")
    await editor.click();
    await editor.evaluate((el) => {
      const view = (el as EditorDOM).cmTile.root.view;
      view.dispatch({ selection: { anchor: 5 } });
    });
    await editor.pressSequentially("中間の追記。");

    const caretBeforeAutosave = await editor.evaluate((el) => {
      const view = (el as EditorDOM).cmTile.root.view;
      return { from: view.state.selection.main.from, to: view.state.selection.main.to };
    });
    expect(caretBeforeAutosave).toEqual({ from: 11, to: 11 });

    // Trigger 1-second autosave and wait for "保存済み"
    await page.clock.runFor(1000);
    await expect(page.locator(".save-state")).toHaveText("保存済み");

    // Focus and exact mid-document caret must not have moved
    await expect(editor).toBeFocused();
    const caretAfterAutosave = await editor.evaluate((el) => {
      const view = (el as EditorDOM).cmTile.root.view;
      return { from: view.state.selection.main.from, to: view.state.selection.main.to };
    });
    expect(caretAfterAutosave).toEqual(caretBeforeAutosave);

    // Also verify title textarea selectionStart / selectionEnd survive autosave
    const title = page.getByLabel("ノート名（必須）");
    await title.click();
    await title.evaluate((el) => (el as HTMLTextAreaElement).setSelectionRange(4, 4));
    await title.pressSequentially("確認");
    const titleSelectionBefore = await title.evaluate((el) => [
      (el as HTMLTextAreaElement).selectionStart,
      (el as HTMLTextAreaElement).selectionEnd,
    ]);
    await page.clock.runFor(1000);
    await expect(page.locator(".save-state")).toHaveText("保存済み");
    await expect(title).toBeFocused();
    const titleSelectionAfter = await title.evaluate((el) => [
      (el as HTMLTextAreaElement).selectionStart,
      (el as HTMLTextAreaElement).selectionEnd,
    ]);
    expect(titleSelectionAfter).toEqual(titleSelectionBefore);
  } finally {
    await request.delete(path);
  }
});

test("delayed autosave response never reverts newer typing in body or title", async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const { document } = await (await request.post("/api/documents", {
    data: { title: "遅延保存", content: "開始。" },
  })).json();
  const path = `/api/documents/${document.id}`;
  const gate = deferred();
  let puts = 0;

  await page.route(`**${path}?*`, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    puts++;
    if (puts === 1) {
      const response = await route.fetch();
      await gate.promise;
      await route.fulfill({ response });
      return;
    }
    return route.continue();
  });

  try {
    await page.clock.install();
    await page.goto(`/workspaces/default/documents/${document.id}`);
    await page.getByRole("button", { name: "編集", exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Markdown本文" });
    await expect(editor).toBeVisible();
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));

    await editor.click();
    await editor.press("ControlOrMeta+End");
    await editor.pressSequentially("前半の入力。");
    await page.clock.runFor(1000);
    await expect.poll(() => puts).toBe(1);
    await expect(page.locator(".save-state")).toHaveText("保存中…");

    // Type additional words BEFORE the delayed first PUT response resolves
    await editor.pressSequentially("応答待ち中に書いた後半。");
    const caretBeforeResolve = await editor.evaluate((el) => {
      const view = (el as EditorDOM).cmTile.root.view;
      return view.state.selection.main.head;
    });

    gate.release();
    await expect(page.locator(".save-state")).toHaveText("未保存の変更");
    await expect(editor).toBeFocused();
    await expect(editor).toHaveText("開始。前半の入力。応答待ち中に書いた後半。");

    const caretAfterResolve = await editor.evaluate((el) => {
      const view = (el as EditorDOM).cmTile.root.view;
      return view.state.selection.main.head;
    });
    expect(caretAfterResolve).toBe(caretBeforeResolve);

    // Next autosave tick saves the full newer text
    await page.clock.runFor(1000);
    await expect(page.locator(".save-state")).toHaveText("保存済み");
    expect(puts).toBe(2);
    const persisted = await (await request.get(path)).json();
    expect(persisted.content).toBe("開始。前半の入力。応答待ち中に書いた後半。");
  } finally {
    gate.release();
    await page.unrouteAll({ behavior: "wait" });
    await request.delete(path);
  }
});

test("save status transitions and IME composition cause 0px body vertical shift (CLS = 0)", async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const { document } = await (await request.post("/api/documents", {
    data: { title: "レイアウトシフト計測", content: "安定した執筆画面の計測。" },
  })).json();
  const path = `/api/documents/${document.id}`;
  const gate = deferred();
  let puts = 0;

  await page.route(`**${path}?*`, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    puts++;
    if (puts === 1) {
      const response = await route.fetch();
      await gate.promise;
      await route.fulfill({ response });
      return;
    }
    return route.continue();
  });

  try {
    await page.clock.install();
    await page.goto(`/workspaces/default/documents/${document.id}`);
    await page.getByRole("button", { name: "編集", exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Markdown本文" });
    await expect(editor).toBeVisible();
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));

    const measureLayout = () => page.evaluate(() => ({
      editorTop: document.querySelector(".cm-content")!.getBoundingClientRect().top,
      headerHeight: Math.round(document.querySelector("header.app-topbar")!.getBoundingClientRect().height),
    }));

    // 1. Clean (保存済み)
    await expect(page.locator(".save-state")).toHaveText("保存済み");
    const clean = await measureLayout();
    expect(clean.headerHeight).toBe(56);

    // 2. IME composing (入力中 / 未保存の変更)
    await editor.click();
    await editor.press("ControlOrMeta+End");
    await editor.dispatchEvent("compositionstart");
    await editor.pressSequentially("変換中");
    const composing = await measureLayout();
    expect(composing.editorTop - clean.editorTop).toBe(0);
    expect(composing.headerHeight).toBe(56);

    await editor.dispatchEvent("compositionend");

    // 3. Dirty (未保存の変更)
    await expect(page.locator(".save-state")).toHaveText("未保存の変更");
    const dirtyState = await measureLayout();
    expect(dirtyState.editorTop - clean.editorTop).toBe(0);
    expect(dirtyState.headerHeight).toBe(56);

    // 4. Saving (保存中…)
    await page.clock.runFor(1000);
    await expect.poll(() => puts).toBe(1);
    await expect(page.locator(".save-state")).toHaveText("保存中…");
    const savingState = await measureLayout();
    expect(savingState.editorTop - clean.editorTop).toBe(0);
    expect(savingState.headerHeight).toBe(56);

    // 5. Saved (保存済み)
    gate.release();
    await expect(page.locator(".save-state")).toHaveText("保存済み");
    const savedState = await measureLayout();
    expect(savedState.editorTop - clean.editorTop).toBe(0);
    expect(savedState.headerHeight).toBe(56);
  } finally {
    gate.release();
    await page.unrouteAll({ behavior: "wait" });
    await request.delete(path);
  }
});

test("save failure retains input and succeeds cleanly on manual retry", async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const { document } = await (await request.post("/api/documents", {
    data: { title: "保存失敗リカバリ", content: "元の本文。" },
  })).json();
  const path = `/api/documents/${document.id}`;
  let failOnce = true;

  await page.route(`**${path}?*`, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    if (failOnce) {
      failOnce = false;
      return route.fulfill({ status: 400, json: { error: "一時的な保存拒否" } });
    }
    return route.continue();
  });

  try {
    await page.clock.install();
    await page.goto(`/workspaces/default/documents/${document.id}`);
    await page.getByRole("button", { name: "編集", exact: true }).click();
    const editor = page.getByRole("textbox", { name: "Markdown本文" });
    await expect(editor).toBeVisible();
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));

    await editor.click();
    await editor.press("ControlOrMeta+End");
    await editor.pressSequentially(" 失いたくない追記。");
    await page.clock.runFor(1000);

    await expect(page.locator(".save-state")).toHaveText("保存できませんでした");
    await expect(page.getByRole("alert")).toContainText("入力内容はこの画面に残っています");
    await expect(editor).toHaveText("元の本文。 失いたくない追記。");

    await page.getByRole("button", { name: "保存を再試行", exact: true }).click();
    await expect(page.locator(".save-state")).toHaveText("保存済み");
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect((await (await request.get(path)).json()).content).toBe("元の本文。 失いたくない追記。");
  } finally {
    await page.unrouteAll({ behavior: "wait" });
    await request.delete(path);
  }
});

test("focus sidebar toggle persists, edit/read/preview stay aligned, and 390px mobile has zero overflow", async ({ page, request }) => {
  const { document } = await (await request.post("/api/documents", {
    data: {
      title: "集中執筆とモバイル確認",
      content: "# 見出し\n\n静かに自分の考えを書き進める本文。\n\n- 箇条書き1\n- 箇条書き2",
    },
  })).json();
  const path = `/api/documents/${document.id}`;

  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/workspaces/default/documents/${document.id}`);
    await page.getByRole("button", { name: "編集", exact: true }).click();

    const sidebar = page.locator("#note-sidebar");
    const toggle = page.locator("[data-sidebar-toggle]");
    await expect(sidebar).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");

    // Measure edit column width before switching to read mode
    const editPaperBox = await page.locator(".note-paper").boundingBox();
    await page.getByRole("button", { name: "閲覧", exact: true }).click();
    const readPaperBox = await page.locator(".note-paper").boundingBox();
    expect(Math.abs(editPaperBox!.width - readPaperBox!.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(editPaperBox!.x - readPaperBox!.x)).toBeLessThanOrEqual(2);
    await page.getByRole("button", { name: "編集", exact: true }).click();

    // Toggle focus writing mode (hide sidebar) and verify persistence across reload
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(sidebar).toBeHidden();
    await expect(page.locator(".note-layout")).toHaveClass(/is-focus-mode/);
    const focusPaperBox = await page.locator(".note-paper").boundingBox();
    const mainBox = await page.locator("main.document-workspace").boundingBox();
    expect(focusPaperBox!.width).toBeLessThanOrEqual(720);
    // Centered within main workspace column
    expect(Math.abs((focusPaperBox!.x + focusPaperBox!.width / 2) - (mainBox!.x + mainBox!.width / 2))).toBeLessThanOrEqual(16);

    // Collapsing the left App Shell sidebar centers the focus paper in the full 1280px viewport
    await page.locator('[data-testid="sidebar-toggle"]').click();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-sidebar-collapsed", "true");
    await expect.poll(async () => {
      const box = await page.locator(".note-paper").boundingBox();
      return Math.abs(box!.x + box!.width / 2 - 640);
    }).toBeLessThanOrEqual(16);
    await page.locator('[data-testid="sidebar-toggle"]').click();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-sidebar-collapsed", "false");

    await page.reload();
    await expect(page.locator("#note-sidebar")).toBeHidden();
    await expect(page.locator("[data-sidebar-toggle]")).toHaveAttribute("aria-expanded", "false");

    // Re-open sidebar and verify preview toggle works
    await page.locator("[data-sidebar-toggle]").click();
    await expect(page.locator("#note-sidebar")).toBeVisible();
    await page.getByRole("button", { name: "編集", exact: true }).click();
    await page.getByRole("button", { name: "プレビューを表示", exact: true }).click();
    await expect(page.getByLabel("ノートのプレビュー")).toContainText("静かに自分の考えを書き進める本文。");
    await page.getByRole("button", { name: "プレビューを非表示", exact: true }).click();

    // 390px mobile check: zero horizontal overflow and comfortable editing
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await page.getByRole("button", { name: "編集", exact: true }).click();
    const mobileMetrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      headerHeight: Math.round(document.querySelector("header.app-topbar")!.getBoundingClientRect().height),
    }));
    expect(mobileMetrics.scrollWidth).toBeLessThanOrEqual(mobileMetrics.innerWidth);
    expect(mobileMetrics.headerHeight).toBe(56);
  } finally {
    await request.delete(path);
  }
});
