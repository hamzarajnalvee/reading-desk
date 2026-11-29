// Placing a selected passage on the open plane: the canvas pans when the pointer
// nears an edge, and the note stays where the pointer was released.
import { BRANCH_W } from "./plane";
import { clamp } from "./util";

/** The gap between the page and a margin, matching `.canvas.open .margin-*` in cards.css. */
const PAGE_GAP = 28;
const EDGE = 72;
const PAN = 28;

/**
 * How far to scroll the canvas this frame so it keeps up with a drag.
 * `box` and `x`/`y` are in the same (viewport) coordinates. Positive dx/dy scroll right and down.
 */
export function edgePan(box: { left: number; top: number; right: number; bottom: number }, x: number, y: number): { dx: number; dy: number } {
  const speed = (into: number) => {
    const t = Math.max(0, Math.min(1, into / EDGE));
    return t * t * PAN;
  };
  let dx = 0, dy = 0;
  if (x < box.left + EDGE) dx = -speed(box.left + EDGE - x);
  else if (x > box.right - EDGE) dx = speed(x - (box.right - EDGE));
  if (y < box.top + EDGE) dy = -speed(box.top + EDGE - y);
  else if (y > box.bottom - EDGE) dy = speed(y - (box.bottom - EDGE));
  return { dx, dy };
}

export interface DropNudge {
  side: "left" | "right";
  /** Set when the drop is away from the passage's own slot, so the card stays where it was released. */
  nudge?: { away: number; dy: number };
}

/**
 * Where a linked note lands. Coordinates are canvas units.
 * A drop beside the passage keeps the usual slot. A drop above, below, or further out
 * is remembered as a nudge, so the card does not snap back level with the passage.
 */
export function nudgeForDrop(
  drop: { x: number; y: number },
  page: { left: number; right: number },
  passageY: number,
  sideHint?: "left" | "right",
): DropNudge {
  const mid = (page.left + page.right) / 2;
  const side = sideHint ?? (drop.x < mid ? "left" : "right");
  const inner = side === "right" ? page.right + PAGE_GAP : page.left - PAGE_GAP;
  const naturalTop = Math.max(0, passageY - 6);
  const dy = Math.round(drop.y - 16 - naturalTop);
  const away = side === "right"
    ? Math.round(drop.x - inner - BRANCH_W / 2)
    : Math.round(inner - drop.x - BRANCH_W / 2);
  const inSlotX = side === "right"
    ? drop.x >= inner - 8 && drop.x <= inner + BRANCH_W + 24
    : drop.x <= inner + 8 && drop.x >= inner - BRANCH_W - 24;
  if (inSlotX && Math.abs(dy) < 48) return { side };
  return { side, nudge: { away: clamp(away, -4000, 4000), dy: clamp(dy, -4000, 4000) } };
}
