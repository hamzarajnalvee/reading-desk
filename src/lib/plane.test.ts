import { describe, expect, it } from "vitest";
import { BRANCH_W, PLANE_ROOM, branchSpan, openPlane } from "./plane";

const view = { viewW: 1440, viewH: 800 };

describe("openPlane", () => {
  it("centres a page that fits, with room to pan on every side", () => {
    const plane = openPlane({ pageW: 680, pageH: 560, pageX: 0, pageY: 0, leftReach: 0, rightReach: 0, lowest: 0, ...view });
    expect(plane.pageLeft).toBe(PLANE_ROOM);
    expect(plane.pageTop).toBe(PLANE_ROOM);
    expect(plane.width).toBe(PLANE_ROOM + 680 + PLANE_ROOM);
    expect(plane.height).toBeGreaterThan(800);
  });

  it("grows past the window when a branch is wider than the old margin", () => {
    const reach = branchSpan(1600, 0, false);
    const plane = openPlane({ pageW: 680, pageH: 560, pageX: 0, pageY: 0, leftReach: 0, rightReach: reach, lowest: 400, ...view });
    expect(reach).toBeGreaterThan(900);
    expect(plane.width).toBeGreaterThan(view.viewW + 800);
    expect(plane.pageLeft + 680 + reach).toBeLessThan(plane.width);
  });

  it("keeps a page that was slid left inside the plane", () => {
    const plane = openPlane({ pageW: 680, pageH: 560, pageX: -2000, pageY: 0, leftReach: BRANCH_W, rightReach: 0, lowest: 0, ...view });
    expect(plane.pageLeft - BRANCH_W).toBeGreaterThanOrEqual(PLANE_ROOM);
    expect(plane.width).toBeGreaterThan(view.viewW);
  });

  it("grows downward to the lowest branch", () => {
    const plane = openPlane({ pageW: 680, pageH: 560, pageX: 0, pageY: 0, leftReach: 0, rightReach: 0, lowest: 2400, ...view });
    expect(plane.height).toBeGreaterThanOrEqual(2400 + PLANE_ROOM);
  });
});
