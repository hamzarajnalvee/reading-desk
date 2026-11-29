import { describe, expect, it } from "vitest";
import type { TreeNode } from "../data/types";
import { collectionGroups } from "./collection";

const node = (partial: Partial<TreeNode> & Pick<TreeNode, "id" | "kind">): TreeNode => ({
  treeId: "t", title: partial.id, parentId: "p", anchors: [], createdAt: 0, ...partial,
});

describe("collectionGroups", () => {
  it("builds a collection of each kind, with Wikipedia apart from other definitions", () => {
    const groups = collectionGroups([
      node({ id: "paper", kind: "source" }),
      node({ id: "wiki", kind: "definition", defSource: { site: "Wikipedia", url: "https://en.wikipedia.org/wiki/Telos" } }),
      node({ id: "dict", kind: "definition", defSource: { site: "Wiktionary", url: "https://en.wiktionary.org" } }),
      node({ id: "ask", kind: "explanation" }),
      node({ id: "note", kind: "note" }),
      node({ id: "clip", kind: "clipping" }),
    ]);
    expect(groups.map((g) => g.label)).toEqual(["Links", "Wikipedia", "Definitions", "Claude", "Notes", "Clippings"]);
    expect(groups.find((g) => g.id === "wiki")!.items.map((n) => n.id)).toEqual(["wiki"]);
    expect(groups.find((g) => g.id === "definition")!.items.map((n) => n.id)).toEqual(["dict"]);
  });

  it("leaves out kinds that have nothing", () => {
    expect(collectionGroups([node({ id: "n", kind: "note" })]).map((g) => g.id)).toEqual(["note"]);
  });
});
