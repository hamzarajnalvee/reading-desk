import { describe, expect, it } from "vitest";
import type { TreeNode } from "../data/types";
import { chainFromPage, lineageOf } from "./lineage";

const node = (id: string, parentId: string | null, createdAt: number): TreeNode => ({
  id, treeId: "t", kind: "note", title: id, parentId, anchors: [], body: "", createdAt,
});

const nodes: Record<string, TreeNode> = {
  page: node("page", null, 0),
  letter: node("letter", "page", 1),
  other: node("other", "page", 2),
  note: node("note", "letter", 3),
  source: node("source", "letter", 4),
  deep: node("deep", "source", 5),
};

describe("lineageOf", () => {
  it("follows a chain from the page down to the focus", () => {
    expect(chainFromPage(nodes, "page", "deep")).toEqual(["letter", "source", "deep"]);
    expect(chainFromPage(nodes, "page", "page")).toEqual([]);
    expect(chainFromPage(nodes, "page", "missing")).toEqual([]);
  });

  it("keeps the passage's branch and its children full", () => {
    const g = lineageOf(nodes, "page", "letter");
    expect(g.rootId).toBe("letter");
    expect([...g.full].sort()).toEqual(["letter", "note", "source"]);
    expect(g.columns).toHaveLength(1);
    expect(g.columns[0].cards.every((c) => c.full)).toBe(true);
  });

  it("shrinks siblings once the focus moves deeper, and opens that branch's children", () => {
    const g = lineageOf(nodes, "page", "source");
    expect(g.columns.map((c) => c.cards.map((card) => `${card.id}:${card.full ? "full" : "title"}`))).toEqual([
      ["note:title", "source:full"],
      ["deep:full"],
    ]);
    expect(g.full.has("letter")).toBe(true);
    expect(g.full.has("note")).toBe(false);
    expect(g.full.has("deep")).toBe(true);
  });

  it("ignores a focus that did not grow from this page", () => {
    expect(lineageOf(nodes, "page", "other").rootId).toBe("other");
    expect(lineageOf(nodes, "page", null).columns).toHaveLength(0);
    expect(lineageOf({ ...nodes, stray: node("stray", "elsewhere", 9) }, "page", "stray").rootId).toBe(null);
  });
});
