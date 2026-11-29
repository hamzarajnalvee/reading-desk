// The branches on a page, gathered by what they are, so you can jump to one
// without keeping every card open while you scroll.
import type { TreeNode } from "../data/types";

export interface CollectionGroup {
  id: string;
  label: string;
  items: TreeNode[];
}

const GROUPS: { id: string; label: string; take: (n: TreeNode) => boolean }[] = [
  { id: "source", label: "Links", take: (n) => n.kind === "source" },
  { id: "wiki", label: "Wikipedia", take: (n) => n.kind === "definition" && n.defSource?.site === "Wikipedia" },
  { id: "definition", label: "Definitions", take: (n) => n.kind === "definition" && n.defSource?.site !== "Wikipedia" },
  { id: "explanation", label: "Claude", take: (n) => n.kind === "explanation" },
  { id: "note", label: "Notes", take: (n) => n.kind === "note" },
  { id: "clipping", label: "Clippings", take: (n) => n.kind === "clipping" },
];

/** Groups that have something in them, in a stable order. */
export function collectionGroups(nodes: TreeNode[]): CollectionGroup[] {
  return GROUPS.map((g) => ({ id: g.id, label: g.label, items: nodes.filter(g.take) })).filter((g) => g.items.length > 0);
}
