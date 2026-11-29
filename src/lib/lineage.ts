// Which branches are full size on the page you're reading.
// The passage in front of you, the branch that grew from it, and the branches that grew from that one
// stay full. Everything else on the canvas shrinks to a title. Nothing here opens a new page.

import type { TreeNode } from "../data/types";

export interface LineageCard {
  id: string;
  full: boolean;
}

export interface LineageColumn {
  /** The branch these cards hang beside. */
  parentId: string;
  cards: LineageCard[];
}

export interface Lineage {
  /** The branch of this page the focus grew from. */
  rootId: string | null;
  /** Cards drawn at full size. */
  full: Set<string>;
  /** Columns stepping out from the page: each holds the children of one branch on the way to the focus. */
  columns: LineageColumn[];
}

const EMPTY: Lineage = { rootId: null, full: new Set(), columns: [] };

export function childrenOf(nodes: Record<string, TreeNode>, id: string): string[] {
  return Object.values(nodes)
    .filter((n) => n.parentId === id)
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    .map((n) => n.id);
}

/** From the focused branch up to the one whose parent is this page. Empty when the focus is not under the page. */
export function chainFromPage(nodes: Record<string, TreeNode>, pageId: string, focusId: string): string[] {
  const seen = new Set<string>();
  const up: string[] = [];
  let cur: TreeNode | undefined = nodes[focusId];
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    up.push(cur.id);
    if (cur.parentId === pageId) break;
    const next: TreeNode | undefined = cur.parentId ? nodes[cur.parentId] : undefined;
    cur = next;
  }
  if (!up.length || nodes[up[up.length - 1]]?.parentId !== pageId) return [];
  return up.reverse();
}

/**
 * Full cards follow the focus. Its ancestors on this page stay full, and so do its children.
 * Siblings along the way stay in the column, shrunk to titles, so the shape is still there.
 */
export function lineageOf(nodes: Record<string, TreeNode>, pageId: string, focusId: string | null): Lineage {
  if (!focusId) return EMPTY;
  const chain = chainFromPage(nodes, pageId, focusId);
  if (!chain.length) return EMPTY;
  const full = new Set(chain);
  const columns: LineageColumn[] = [];
  for (const id of chain) {
    const kids = childrenOf(nodes, id);
    if (!kids.length) continue;
    const allFull = id === focusId;
    columns.push({
      parentId: id,
      cards: kids.map((kid) => ({ id: kid, full: allFull || chain.includes(kid) })),
    });
    for (const kid of kids) if (allFull || chain.includes(kid)) full.add(kid);
  }
  return { rootId: chain[0], full, columns };
}
