import { describe, expect, it } from "vitest";
import { edgePan, nudgeForDrop } from "./dragPlace";

const box = { left: 0, top: 0, right: 1000, bottom: 800 };

describe("edgePan", () => {
  it("stays still while the pointer is away from every edge", () => {
    expect(edgePan(box, 500, 400)).toEqual({ dx: 0, dy: 0 });
  });

  it("scrolls toward the edge the pointer is pushing", () => {
    expect(edgePan(box, 8, 400).dx).toBeLessThan(0);
    expect(edgePan(box, 8, 400).dy).toBe(0);
    expect(edgePan(box, 990, 400).dx).toBeGreaterThan(0);
    expect(edgePan(box, 500, 6).dy).toBeLessThan(0);
    expect(edgePan(box, 500, 790).dy).toBeGreaterThan(0);
  });

  it("pans faster the closer the pointer is to the edge", () => {
    const near = Math.abs(edgePan(box, 4, 400).dx);
    const further = Math.abs(edgePan(box, 60, 400).dx);
    expect(near).toBeGreaterThan(further);
  });
});

describe("nudgeForDrop", () => {
  const page = { left: 400, right: 1000 };

  it("keeps a drop beside the passage in the usual slot", () => {
    expect(nudgeForDrop({ x: 1100, y: 500 }, page, 500)).toEqual({ side: "right" });
    expect(nudgeForDrop({ x: 200, y: 500 }, page, 500)).toEqual({ side: "left" });
  });

  it("remembers a drop above the page so the card stays up there", () => {
    const placed = nudgeForDrop({ x: 700, y: 80 }, page, 520);
    expect(placed.side).toBe("right");
    expect(placed.nudge!.dy).toBeLessThan(-100);
  });

  it("remembers a drop below the page", () => {
    const placed = nudgeForDrop({ x: 300, y: 1400 }, page, 520, "left");
    expect(placed.side).toBe("left");
    expect(placed.nudge!.dy).toBeGreaterThan(100);
  });
});
