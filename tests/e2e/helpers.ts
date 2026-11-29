import { expect, type Locator, type Page } from "@playwright/test";

/** Dismiss the first-run tour if it is on screen, so it doesn't cover the control under test. */
export async function dismissTips(page: Page) {
  const skip = page.getByRole("dialog", { name: "Tip" }).getByRole("button", { name: "Skip" });
  if (await skip.waitFor({ timeout: 1500 }).then(() => true, () => false)) await skip.click();
}

/** Open a tree (optionally at a trail) with first-run tips dismissed. */
export async function openTree(page: Page, treeId = "tr-payments", path?: string[]) {
  await page.goto(`/tree/${treeId}${path ? `?path=${path.join(",")}` : ""}`);
  await expect(page.getByTestId("card").first()).toBeVisible();
  await dismissTips(page);
}

/** Open the margin of branch cards beside the page (it starts hidden so the page sits alone). */
export async function showBranches(page: Page) {
  // Earlier cards sit under later ones, so use the newest card's button.
  const toggle = page.getByTestId("branches-toggle").last();
  if ((await toggle.getAttribute("aria-pressed")) !== "true") await toggle.click();
  await expect(page.locator('[data-testid="margin"]').first()).toBeVisible();
  // Branch cards slide to their passages when the margin opens; let them settle.
  await page.waitForTimeout(450);
}

export const card = (page: Page, nodeId: string) => page.locator(`[data-testid="card"][data-node="${nodeId}"]`);

/** Select an exact phrase inside a card, the way a user's drag would, and show the toolbar. */
export async function selectPhrase(cardEl: Locator, phrase: string) {
  const block = cardEl.locator("[data-block]", { hasText: phrase }).first();
  await block.scrollIntoViewIfNeeded();
  await block.evaluate((el, text) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n: Node | null;
    while ((n = walker.nextNode())) {
      const i = n.textContent!.indexOf(text);
      if (i >= 0) {
        const r = document.createRange();
        r.setStart(n, i); r.setEnd(n, i + text.length);
        const s = window.getSelection()!;
        s.removeAllRanges(); s.addRange(r);
        return;
      }
    }
    throw new Error(`Phrase not found in a single text node: ${text}`);
  }, phrase);
  await cardEl.locator(".sheet-wrap").dispatchEvent("mousedown");
  await cardEl.locator(".sheet-wrap").dispatchEvent("mouseup");
  await expect(cardEl.getByTestId("selection-toolbar")).toBeVisible();
}

/** A point in a card's margin, in view, that no branch covers. */
export async function emptyMarginPoint(cardEl: Locator) {
  const margin = cardEl.locator('[data-testid="margin"][data-side="right"]');
  // The plane is wider than the window. Bring the strip beside the page into view before choosing a point.
  await margin.evaluate(async (el) => {
    const scroller = el.closest(".card-scroll") as HTMLElement | null;
    if (!scroller) return;
    const mr = el.getBoundingClientRect();
    const er = scroller.getBoundingClientRect();
    // Park the space beside the page in the middle of the window. A point at the window's edge makes the drag scroll, and the page slides under the cursor.
    scroller.scrollLeft += mr.left - (er.left + er.width * 0.58);
    // Cards slide to their passages. Wait until they've arrived, or the gap we pick closes under the cursor.
    const tops = () => [...el.querySelectorAll("[data-branch]")].map((c) => Math.round(c.getBoundingClientRect().top)).join(",");
    let prev = "";
    for (let i = 0; i < 20; i++) {
      const now = tops();
      if (now && now === prev) return;
      prev = now;
      await new Promise((r) => setTimeout(r, 60));
    }
  });
  return margin.evaluate((margin) => {
    const mr = margin.getBoundingClientRect();
    const frame = margin.closest(".card-scroll")!.getBoundingClientRect();
    const x = Math.min(Math.max(mr.left + 64, frame.left + 80), frame.right - 80);
    for (let y = frame.top + 80; y < frame.bottom - 80; y += 12) {
      const hit = document.elementFromPoint(x, y) as HTMLElement | null;
      if (hit && margin.contains(hit) && !hit.closest("[data-branch]")) return { x, y };
    }
    throw new Error("No empty margin space in view");
  });
}

export async function dragThreadTo(page: Page, cardEl: Locator, x: number, y: number) {
  const h = await cardEl.getByTestId("thread-handle").boundingBox();
  if (!h) throw new Error("Thread handle not visible");
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move((h.x + x) / 2, (h.y + y) / 2, { steps: 6 });
  await page.mouse.move(x, y, { steps: 6 });
  await page.mouse.up();
}

/** Drag the current text selection onto a point on the open plane (beside the page). */
export async function dragSelectionTo(page: Page, cardEl: Locator, x: number, y: number) {
  const start = await cardEl.evaluate(() => {
    const s = window.getSelection();
    if (!s || s.isCollapsed || s.rangeCount === 0) throw new Error("No selection");
    const r = s.getRangeAt(0).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move((start.x + x) / 2, (start.y + y) / 2, { steps: 6 });
  await page.mouse.move(x, y, { steps: 6 });
  await page.mouse.up();
}

export async function paste(page: Page, data: Record<string, string>) {
  await page.evaluate((d) => {
    const dt = new DataTransfer();
    Object.entries(d).forEach(([k, v]) => dt.setData(k, v));
    document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, data);
}

/** The trail in the address bar, decoded (the app writes ?path=a,b,c). */
export async function expectPath(page: Page, ids: string[]) {
  await expect.poll(() => new URL(page.url()).searchParams.get("path")).toBe(ids.join(","));
}
