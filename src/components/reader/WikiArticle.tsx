// A Wikipedia article rendered as its own page: images, infobox and links stay, and each paragraph
// keeps a block id so a selection can still be quoted.
import { useLayoutEffect, useMemo, useRef } from "react";
import type { Block } from "../../data/types";
import { resolveRange } from "../../lib/anchors";
import { sanitizeWiki, wikiLeaves } from "../../lib/wiki";
import type { MarkSpec } from "./DocumentSheet";

const SKIP_MARK = new Set(["weblink", "toclink"]);

function unwrapMarks(root: HTMLElement) {
  root.querySelectorAll("mark.mk").forEach((m) => {
    const parent = m.parentNode;
    if (!parent) return;
    while (m.firstChild) parent.insertBefore(m.firstChild, m);
    parent.removeChild(m);
  });
  root.normalize();
}

function wrapRange(el: Element, start: number, end: number, id: string, kind: string, hot: boolean) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const hits: { n: Text; from: number; to: number }[] = [];
  let seen = 0;
  let n: Node | null;
  while ((n = walker.nextNode())) {
    const len = n.textContent?.length ?? 0;
    const from = Math.max(start, seen);
    const to = Math.min(end, seen + len);
    if (to > from) hits.push({ n: n as Text, from: from - seen, to: to - seen });
    seen += len;
  }
  for (const hit of hits.reverse()) {
    let mid = hit.n;
    if (hit.to < mid.length) mid.splitText(hit.to);
    if (hit.from > 0) mid = mid.splitText(hit.from);
    const mark = document.createElement("mark");
    mark.className = `mk k-${kind}${hot ? " hot" : ""}`;
    mark.dataset.ann = id;
    mark.dataset.kind = kind;
    mid.parentNode?.insertBefore(mark, mid);
    mark.appendChild(mid);
  }
}

function paintMarks(root: HTMLElement, blocks: Block[], marks: MarkSpec[], hotId: string | null) {
  const by = new Map<string, { start: number; end: number; id: string; kind: string }[]>();
  for (const m of marks) {
    if (SKIP_MARK.has(m.kind)) continue;
    for (const a of m.anchors) {
      const block = blocks.find((b) => b.id === a.blockId);
      const range = block && resolveRange(block, a);
      if (!range) continue;
      const list = by.get(a.blockId) || [];
      list.push({ start: range[0], end: range[1], id: m.id, kind: m.kind });
      by.set(a.blockId, list);
    }
  }
  for (const [blockId, list] of by) {
    const el = root.querySelector(`[data-block="${CSS.escape(blockId)}"]`);
    if (!el) continue;
    list.sort((a, b) => b.start - a.start || b.end - a.end);
    for (const r of list) wrapRange(el, r.start, r.end, r.id, r.kind, hotId === r.id);
  }
}

export function WikiArticle({ html, blocks, marks, hotId, flashBlockId, onLink }: {
  html: string;
  blocks: Block[];
  marks?: MarkSpec[];
  hotId?: string | null;
  flashBlockId?: string | null;
  onLink?: (href: string, title: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const safe = useMemo(() => sanitizeWiki(html), [html]);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    unwrapMarks(root);
    const leaves = wikiLeaves(root);
    leaves.forEach((el) => { el.removeAttribute("data-block"); el.removeAttribute("id"); });
    if (leaves.length === blocks.length) {
      leaves.forEach((el, i) => { el.dataset.block = blocks[i].id; el.id = `block-${blocks[i].id}`; });
    } else {
      const used = new Set<HTMLElement>();
      for (const b of blocks) {
        const want = b.text.replace(/\s+/g, " ").trim();
        const el = leaves.find((e) => !used.has(e) && (e.textContent || "").replace(/\s+/g, " ").trim() === want);
        if (!el) continue;
        used.add(el);
        el.dataset.block = b.id;
        el.id = `block-${b.id}`;
      }
    }
    if (flashBlockId) root.querySelector(`[data-block="${CSS.escape(flashBlockId)}"]`)?.classList.add("flash");
    if (marks?.length) paintMarks(root, blocks, marks, hotId || null);
  }, [safe, blocks, marks, hotId, flashBlockId]);
  return (
    <div ref={ref} className="wiki-article" dangerouslySetInnerHTML={{ __html: safe }}
      onClick={(e) => {
        if (!onLink) return;
        const a = (e.target as HTMLElement).closest("a[href]") as HTMLAnchorElement | null;
        if (!a || !ref.current?.contains(a)) return;
        const href = a.href;
        if (!/^https?:/i.test(href)) return;
        e.preventDefault();
        e.stopPropagation();
        onLink(href, (a.textContent || "").replace(/\s+/g, " ").trim());
      }} />
  );
}
