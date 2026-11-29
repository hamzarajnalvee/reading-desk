// The open canvas. The page sits in open space, and each branch has its own width beside it.
// Nothing is fitted to the window: the plane grows to hold the page, every branch, and room to pan.

/** Free space kept beyond the outermost piece, on every side. */
export const PLANE_ROOM = 640;
/** A branch's width before the reader resizes it. */
export const BRANCH_W = 280;
/** A paper open in its card. */
export const READING_W = 520;

const GAP = 36;
/** The rail of a paper's own branches hangs past the card. */
const RAIL = 280;

/** How far a branch reaches out from the page, including the gap and any drag away from it. */
export function branchSpan(width: number, away: number, reading: boolean): number {
  return width + Math.max(0, away) + (reading ? RAIL : 0) + GAP;
}

export interface OpenPlaneInput {
  pageW: number;
  pageH: number;
  /** The reader's shift of the page, in page units. */
  pageX: number;
  pageY: number;
  /** How far branches reach past the page on each side. */
  leftReach: number;
  rightReach: number;
  /** Canvas y of the lowest branch bottom. 0 when there are none. */
  lowest: number;
  viewW: number;
  viewH: number;
}

export interface OpenPlane {
  width: number;
  height: number;
  pageLeft: number;
  pageTop: number;
}

export function openPlane(i: OpenPlaneInput): OpenPlane {
  const room = PLANE_ROOM;
  // Centre the page in the window, unless its branches need more room on the left.
  const natural = Math.max((i.viewW - i.pageW) / 2, room + i.leftReach) + i.pageX;
  const leftEdge = natural - i.leftReach;
  // Shifting the page left, or a wide branch, grows the plane instead of clipping.
  const pad = leftEdge < room ? room - leftEdge : 0;
  const pageLeft = Math.round(natural + pad);
  const pageTop = Math.round(room + i.pageY);
  const right = pageLeft + i.pageW + i.rightReach + room;
  const bottom = Math.max(pageTop + i.pageH, i.lowest) + room;
  return {
    pageLeft,
    pageTop,
    width: Math.ceil(Math.max(i.viewW, right)),
    height: Math.ceil(Math.max(i.viewH, bottom)),
  };
}
