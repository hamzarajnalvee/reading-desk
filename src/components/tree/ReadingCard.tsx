// One card in the stack: a reading surface with its own margin of branches, joined to their passages by threads.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent } from "react";
import { AlertTriangle, GripHorizontal, ChevronLeft, ChevronRight, ExternalLink, GitBranch, ListTree, Lock, NotebookPen, RotateCw, X } from "lucide-react";
import type { Anchor, Content, Tree, TreeNode } from "../../data/types";
import { useStore } from "../../store/useStore";
import { DocumentSheet, type MarkSpec } from "../reader/DocumentSheet";
import { WikiArticle } from "../reader/WikiArticle";
import { OriginalPages } from "../reader/OriginalPages";
import { Segmented } from "../ui";
import { ThreadLayer, type Thread } from "../reader/ThreadLayer";
import { SELECTION_KEYS, SelectionToolbar, type SelectionAction } from "../reader/SelectionToolbar";
import { BranchCard, KIND_LABEL, kindClass } from "./BranchCard";
import { BranchCollection } from "./BranchCollection";
import { AddDialog } from "./AddDialog";
import { ArticleChooser } from "./ArticleChooser";
import { ContentsPanel } from "./ContentsPanel";
import { contentsLinks, contentsOf, currentEntry } from "../../lib/contents";
import { markFor, rangeForAnchor, reanchor, selectionAnchor, sentenceAnchorAt } from "../../lib/anchors";
import { readTransfer } from "../../lib/clipboard";
import { bodyBlocks, bodyOffset, contentOf } from "../../lib/content";
import { docFromHtml } from "../../lib/ingest";
import { isWikipedia } from "../../lib/wiki";
import { quoteToEssay, branchAsk, branchExplanation, branchWikipedia, loadUrl, noteTitle } from "../../lib/actions";
import { toast } from "../../lib/toast";
import { clamp, plural } from "../../lib/util";
import { isTyping } from "../../lib/hooks";
import { packMargin } from "../../lib/marginLayout";
import { lineageOf } from "../../lib/lineage";
import { BRANCH_W, PLANE_ROOM, READING_W, branchSpan, openPlane } from "../../lib/plane";
import { edgePan, nudgeForDrop } from "../../lib/dragPlace";
import { trackOf } from "../../lib/tracks";
import { parseCite } from "../../lib/writing";

const EMPTY_KIDS: TreeNode[] = [];

type Sel = { anchor: Anchor; tx: number; ty: number; hx: number; hy: number };
type Drag = { from: { anchor?: Anchor; nodeId?: string; relink?: number }; x1: number; y1: number; x2: number; y2: number };

interface Props {
  tree: Tree;
  node: TreeNode;
  index: number;
  active: boolean;
  compact: boolean;
  onActivate: () => void;
  onOpen: (childId: string) => void;
  onClose?: () => void;
  onSpine: () => void;
}

export function ReadingCard({ tree, node, index, active, compact, onActivate, onOpen, onClose, onSpine }: Props) {
  const docs = useStore((s) => s.docs);
  const allNodes = useStore((s) => s.nodes);
  const allHighlights = useStore((s) => s.highlights);
  const branchesOpen = useStore((s) => !!s.ui.branchesOpen);
  const readingBeside = useStore((s) => s.ui.readingBeside ?? null);
  const { addBranch, updateNode, addAnchor, removeAnchor, replaceAnchor, addHighlight, updateHighlight, removeHighlight, setUI } = useStore.getState();
  const locked = !!tree.locked;
  /** Your own writing can be typed into directly. Sources keep the original's words. */
  const writable = node.kind === "note" && !locked;

  const content: Content = useMemo(() => contentOf(node, docs), [node, docs]);
  const doc = node.docId ? docs[node.docId] : undefined;
  /** A PDF can be read as text or as its original pages (figures, tables, layout). */
  const originalOn = useStore((s) => !!(doc?.hasOriginal && s.ui.originalView?.[doc.id]));
  const setOriginal = (on: boolean) => { if (doc) setUI({ originalView: { ...useStore.getState().ui.originalView, [doc.id]: on } }); };
  const children = useMemo(() => Object.values(allNodes).filter((n) => n.parentId === node.id).sort((a, b) => a.createdAt - b.createdAt), [allNodes, node.id]);
  // A Wikipedia page saved before its images were kept fills them in the next time it is opened.
  useEffect(() => {
    const url = doc?.url;
    if (!doc || !url || doc.articleHtml || !isWikipedia(url) || node.pending) return;
    let live = true;
    fetch(`/api/fetch?url=${encodeURIComponent(url)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { articleHtml?: string } | null) => {
        if (!live || !j?.articleHtml) return;
        const s = useStore.getState();
        const used = Object.values(s.nodes).some((n) => n.anchors.some((a) => a.docId === node.id)) || s.highlights.some((h) => h.nodeId === node.id);
        if (used) { s.updateDoc(doc.id, { articleHtml: j.articleHtml }); return; }
        try {
          const fresh = docFromHtml(j.articleHtml, { title: doc.title, url, site: doc.site, byline: doc.authors, warning: doc.warning, articleHtml: j.articleHtml });
          s.updateDoc(doc.id, {
            articleHtml: j.articleHtml,
            blocks: fresh.blocks.map((b, i) => ({ ...b, id: `${doc.id}-b${i + 1}` })),
            pages: fresh.pages,
            toc: fresh.toc,
          });
        } catch { s.updateDoc(doc.id, { articleHtml: j.articleHtml }); }
      })
      .catch(() => {});
    return () => { live = false };
  }, [doc, node.id, node.pending]);
  const openWikiLink = (href: string, title: string) => {
    if (locked) { window.open(href, "_blank", "noopener"); return; }
    const existing = children.find((c) => c.url === href);
    if (existing) { onOpen(existing.id); return; }
    setUI({ reader: { url: href, title: title || href, treeId: tree.id, parentId: node.id, anchor: null } });
  };
  const kidsByParent = useMemo(() => {
    const m = new Map<string, TreeNode[]>();
    for (const n of Object.values(allNodes)) {
      if (!n.parentId) continue;
      const list = m.get(n.parentId);
      if (list) list.push(n); else m.set(n.parentId, [n]);
    }
    for (const list of m.values()) list.sort((a, b) => a.createdAt - b.createdAt);
    return m;
  }, [allNodes]);
  const grandCounts = useMemo(() => {
    const c: Record<string, number> = {};
    Object.values(allNodes).forEach((n) => { if (n.parentId) c[n.parentId] = (c[n.parentId] || 0) + 1; });
    return c;
  }, [allNodes]);
  const toc = useMemo(() => contentsOf(doc), [doc]);
  const tocLinks = useMemo(() => contentsLinks(content.blocks, toc), [content.blocks, toc]);
  const highlights = useMemo(() => allHighlights.filter((h) => h.nodeId === node.id), [allHighlights, node.id]);
  const marks: MarkSpec[] = useMemo(() => {
    const links: MarkSpec[] = [];
    // A quotation's source line is set in italics.
    content.blocks.forEach((b) => { if (b.attrib != null) links.push({ id: `attrib|${b.id}`, kind: "attrib", anchors: [{ docId: node.id, blockId: b.id, start: b.attrib, end: b.text.length, quote: b.text.slice(b.attrib), page: b.page }] }); });
    content.blocks.forEach((b) => b.links?.forEach((l) => links.push({ id: `link|${b.id}|${l.start}|${l.href}`, kind: "weblink", anchors: [{ docId: node.id, blockId: b.id, start: l.start, end: l.end, quote: b.text.slice(l.start, l.end), page: b.page }] })));
    // The printed contents page: each title it lists jumps to that part.
    tocLinks.forEach((l) => {
      const b = content.blocks.find((x) => x.id === l.blockId)!;
      links.push({ id: `link|${l.blockId}|${l.start}|#${l.target}`, kind: "toclink", anchors: [{ docId: node.id, blockId: l.blockId, start: l.start, end: l.end, quote: b.text.slice(l.start, l.end), page: b.page }] });
    });
    return [
      ...children.map((c) => ({ id: c.id, kind: kindClass(c), anchors: c.anchors })),
      ...highlights.map((h) => ({ id: h.id, kind: "highlight", anchors: [h.anchor] })),
      ...links,
    ];
  }, [children, highlights, content, node.id, tocLinks]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const marginRef = useRef<HTMLDivElement>(null);
  const marginLeftRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  const dragSelRef = useRef<Anchor | null>(null);
  const panRef = useRef(0);
  const panAt = useRef<{ x: number; y: number; draw?: () => void } | null>(null);
  const stopPan = () => {
    if (panRef.current) cancelAnimationFrame(panRef.current);
    panRef.current = 0;
    panAt.current = null;
  };
  /** While a passage is being placed, scroll the canvas when the pointer nears an edge so the plane keeps up. */
  const followCursor = (x: number, y: number, draw?: () => void) => {
    if (compact) return;
    panAt.current = { x, y, draw };
    if (panRef.current) return;
    const tick = () => {
      const at = panAt.current;
      const scroller = scrollRef.current;
      if (!at || !scroller) { panRef.current = 0; return; }
      const { dx, dy } = edgePan(scroller.getBoundingClientRect(), at.x, at.y);
      if (dx || dy) {
        const maxX = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
        const maxY = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        const left = clamp(scroller.scrollLeft + dx, 0, maxX);
        const top = clamp(scroller.scrollTop + dy, 0, maxY);
        if (left !== scroller.scrollLeft || top !== scroller.scrollTop) {
          scroller.scrollLeft = left;
          scroller.scrollTop = top;
          at.draw?.();
        }
      }
      panRef.current = requestAnimationFrame(tick);
    };
    panRef.current = requestAnimationFrame(tick);
  };
  useEffect(() => () => { if (panRef.current) cancelAnimationFrame(panRef.current); }, []);

  const [sel, setSel] = useState<Sel | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [hotId, setHotId] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [layout, setLayout] = useState<{ tops: Record<string, number>; outset: Record<string, number>; threads: Thread[]; leftOn: boolean; colSide?: "left" | "right" | null; colH?: number; scrolls: Record<string, number>; pane: number; pageLeft: number; pageTop: number; planeW: number; planeH: number; sheetW: number }>({ tops: {}, outset: {}, threads: [], leftOn: false, scrolls: {}, pane: 720, pageLeft: 0, pageTop: 0, planeW: 0, planeH: 0, sheetW: 680 });
  /** The branch nearest the line you're reading, and one you chose by clicking. Clicking holds until the line moves to another passage. */
  const [passageRoot, setPassageRoot] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const kidsRef = useRef(children);
  kidsRef.current = children;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const [caretY, setCaretY] = useState<number | null>(null);
  const [caretSide, setCaretSide] = useState<"left" | "right">("right");
  const [dropOn, setDropOn] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [hlMenu, setHlMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [branchAt, setBranchAt] = useState<Anchor | null>(null);
  const [chooser, setChooser] = useState<{ query: string; anchor: Anchor; x: number } | null>(null);
  const [writing, setWriting] = useState(writable && !node.body);
  const [draft, setDraft] = useState(node.body || "");
  const writerRef = useRef<HTMLTextAreaElement>(null);
  const caretRef = useRef<number | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const [tocHere, setTocHere] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  /** The page and the extensions around it scale as one picture. Distances on screen are divided by this to get page units. */
  const zoom = useStore((s) => (compact ? 1 : s.ui.readZoom ?? 1));
  // CSS zoom collapses the box unless it has an explicit width. That width is the canvas,
  // so zoom scales the page and its extensions instead of stretching them to the window.
  const [frameW, setFrameW] = useState(0);
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const apply = () => { const w = canvas.offsetWidth; setFrameW((prev) => (prev === w ? prev : w)); };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [zoom, layout.planeW, branchesOpen]);
  // The page fills a screen of the plane. The words scroll inside it.
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || compact) return;
    const apply = () => {
      scroller.style.setProperty("--workspace-h", `${scroller.clientHeight}px`);
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(scroller);
    return () => ro.disconnect();
  }, [zoom, compact]);
  const sheetWidth = useStore((s) => (compact ? undefined : s.ui.sheetWidth));
  const sheetHeight = useStore((s) => (compact ? undefined : s.ui.sheetHeight));
  const sheetShift = useStore((s) => (compact ? 0 : s.ui.sheetShift ?? 0));
  const sheetLift = useStore((s) => (compact ? 0 : s.ui.sheetLift ?? 0));
  const [livePage, setLivePage] = useState<{ w?: number; h?: number; x: number; y: number } | null>(null);
  const pageW = livePage?.w ?? sheetWidth, pageH = livePage?.h ?? sheetHeight, pageX = livePage?.x ?? sheetShift, pageY = livePage?.y ?? sheetLift;
  /** Drag the grip to move the page, its right edge to change the width, its foot to change the height. Double-click a handle to reset it. */
  const startPageDrag = (mode: "move" | "size" | "height") => (e: RPointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const x0 = e.clientX, y0 = e.clientY, z = zRef.current;
    const w0 = sheetRef.current?.offsetWidth || 680, h0 = sheetRef.current?.offsetHeight || 640, s0 = sheetShift, l0 = sheetLift;
    let next = { w: sheetWidth, h: sheetHeight, x: s0, y: l0 };
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - x0) / z, dy = (ev.clientY - y0) / z;
      // Widening from the right edge keeps the left edge still: the page grows by dx and shifts by half of it.
      if (mode === "move") next = { ...next, x: Math.round(clamp(s0 + dx, -4000, 4000)), y: Math.round(clamp(l0 + dy, -160, 160)) };
      else if (mode === "height") next = { ...next, h: Math.round(clamp(h0 + dy, 280, 1400)) };
      else next = { ...next, w: Math.round(clamp(w0 + dx, 360, 1200)), x: Math.round(clamp(s0 + dx / 2, -4000, 4000)) };
      setLivePage(next);
    };
    const up = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      setUI({ sheetWidth: next.w, sheetHeight: next.h, sheetShift: next.x, sheetLift: next.y }); setLivePage(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const zRef = useRef(zoom);
  zRef.current = zoom;

  const toCanvas = useCallback((x: number, y: number) => { const r = canvasRef.current!.getBoundingClientRect(); const z = zRef.current; return { x: (x - r.left) / z, y: (y - r.top) / z }; }, []);
  const canvasW = () => canvasRef.current?.clientWidth || 900;
  const clearSel = () => { window.getSelection()?.removeAllRanges(); setSel(null); };

  /* ---------- margin layout ---------- */
  /** Which side of the page a branch sits on. Both sides stay available; the plane grows to hold them. */
  const sideOf = useCallback((c: TreeNode, leftOn: boolean): "left" | "right" => (c.side === "left" && leftOn ? "left" : "right"), []);
  const compute = useCallback(() => {
    const canvas = canvasRef.current, sheet = sheetRef.current;
    if (!canvas || !sheet) return;
    const margin = marginRef.current, marginL = marginLeftRef.current;
    const shown = !!margin?.offsetParent;
    const leftOn = !!marginL?.offsetParent;
    const cr = canvas.getBoundingClientRect();
    // `zoom` on the page scales pointer events, but not every browser scales getBoundingClientRect.
    // Measure which one this is, so a card lands on the passage instead of below it.
    const zoomBox = canvas.closest(".zoom-box") as HTMLElement | null;
    const zoomRect = zoomBox?.getBoundingClientRect().height || 0;
    const z = zoomRect > 0 ? zoomBox!.offsetHeight / zoomRect : 1;
    const scroller = scrollRef.current;
    const viewH = (scroller?.clientHeight ?? 800) / (z || 1);
    const viewW = Math.floor((scroller?.clientWidth ?? 900) / Math.min(zoom, 1));
    const pane = Math.max(220, Math.round(viewH - 20));
    const sr = sheet.getBoundingClientRect();
    const mr = shown && margin ? margin.getBoundingClientRect() : null;
    const ml = shown && leftOn && marginL ? marginL.getBoundingClientRect() : null;
    const pageBox = (sheet.querySelector(":scope > .sheet") as HTMLElement | null)?.getBoundingClientRect();
    const clip = pageBox && pageBox.height > 40 ? pageBox : null;
    const all = children.map((c) => {
      let y: number | null = null;
      const ys: { y: number; i: number }[] = [];
      for (const [i, a] of c.anchors.entries()) {
        const m = markFor(sheet, c.id, a.blockId);
        if (!m) continue;
        const r = m.getBoundingClientRect();
        // A branch stays hidden until its passage is on the screen you're reading.
        if (clip && (r.bottom < clip.top + 2 || r.top > clip.bottom - 2)) continue;
        if (y == null) y = (r.top - cr.top) / z;
        ys.push({ y: (r.top - cr.top + Math.min(r.height, 26) / 2) / z, i });
      }
      // A branch with no passage sits beside the page, not in the empty room above it.
      if (y == null && c.anchors.length === 0 && c.marginY != null) {
        const beside = PLANE_ROOM + pageY + 24;
        y = c.marginY < PLANE_ROOM ? beside + Math.min(c.marginY, 180) : c.marginY;
      }
      // While you type on the page its links aren't drawn, so linked cards keep the place they had.
      if (y == null && writing && layoutRef.current.tops[c.id] != null) y = layoutRef.current.tops[c.id] + 6;
      return { c, y, ys: writing ? [] : ys, side: sideOf(c, leftOn) };
    }).filter((o): o is { c: TreeNode; y: number; ys: { y: number; i: number }[]; side: "left" | "right" } => o.y != null).sort((p, q) => p.y - q.y);
    const tops: Record<string, number> = {};
    const outset: Record<string, number> = {};
    const scrolls: Record<string, number> = {};
    const threads: Thread[] = [];
    let lowest = 0;
    // The passage you're on stays full, with the branches that grew from it. The rest shrink to titles.
    const lineage = lineageOf(allNodes, node.id, pinned ?? passageRoot);
    const quiet = (id: string) => lineage.full.size > 0 && !lineage.full.has(id);
    /** Content height, not the height we last fitted the card to, so a long card stays in its scroll. */
    const contentHeight = (id: string) => {
      const el = cardRefs.current.get(id);
      if (!el) return 90;
      const body = el.querySelector(":scope > .bcard-scroll") as HTMLElement | null;
      if (!body) return el.offsetHeight;
      const head = el.querySelector(":scope > .bcard-head") as HTMLElement | null;
      const actions = el.querySelector(":scope > .bcard-actions") as HTMLElement | null;
      const article = body.querySelector(".bcard-article") as HTMLElement | null;
      const cs = getComputedStyle(el);
      const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
      // The article scrolls inside the card, so its own overflow is part of how tall the paper is.
      const extra = article ? Math.max(0, article.scrollHeight - article.clientHeight) : 0;
      return Math.ceil((head?.offsetHeight ?? 0) + body.scrollHeight + extra + (actions?.offsetHeight ?? 0) + pad + 8);
    };
    // Each margin is laid out on its own: cards stack top to bottom, each at its passage or just below the one before.
    // A paper stays in its own card and scrolls there. It does not open a second column down the page.
    let colSide: "left" | "right" | null = null, colH = 0;
    for (const side of ["left", "right"] as const) {
      const items = all.filter((o) => o.side === side);
      // A narrow card hides the left margin; its branches move to the right one, so there's nothing to lay out here.
      if (!mr || !items.length || (side === "left" && !ml)) continue;
      // Linked cards stay level with the passage that opened them. A card that's taller than the
      // screen (or than the gap beside that passage) scrolls inside itself instead of pushing the rest down.
      // Card `top` is relative to the margin; passage positions are relative to the canvas.
      const originY = ((side === "left" ? ml!.top : mr.top) - cr.top) / z;
      const packed = packMargin(items.map((o) => ({
        id: o.c.id,
        // Pack from the passage. A drag is applied afterwards, from wherever the card
        // actually landed, so a card that was pushed down still moves by the whole drag.
        y: Math.max(0, Math.round(o.y - originY - 6)),
        height: quiet(o.c.id) ? 72 : (o.c.size?.h ?? contentHeight(o.c.id)),
        anchored: o.c.anchors.length > 0,
        fixed: !quiet(o.c.id) && !!o.c.size,
      })), pane);
      // Threads leave the page from the edge nearest the card's margin and meet the card level with the passage.
      const x1 = (side === "left" ? sr.left - cr.left : sr.right - cr.left) / z;
      const x2 = side === "left" ? (ml!.right - cr.left) / z - 1 : (mr.left - cr.left) / z + 1;
      for (const o of items) {
        const place = packed[o.c.id];
        if (!place) continue;
        const top = place.top + (o.c.nudge?.dy || 0);
        tops[o.c.id] = top;
        const full = o.c.size?.h ?? contentHeight(o.c.id);
        if (!o.c.size && place.height < full - 2) scrolls[o.c.id] = place.height;
        const cardTop = originY + top;
        lowest = Math.max(lowest, cardTop + place.height);
        // A card dragged further from the page takes its thread with it.
        const away = o.c.nudge?.away || 0, cx2 = x2 + (side === "left" ? -away : away);
        o.ys.forEach(({ y, i }) => threads.push({ key: `${o.c.id}:${i}`, annId: o.c.id, ai: i, kind: kindClass(o.c), x1: Math.round(x1), y1: Math.round(y), x2: Math.round(cx2), y2: Math.round(Math.min(Math.max(y, cardTop + 18), cardTop + place.height - 18)) }));
      }
      // Children of the active branch step out beside it, on this canvas. A further click opens the next column.
      if (lineage.rootId && tops[lineage.rootId] != null && sideOf(allNodes[lineage.rootId], leftOn) === side) {
        const root = allNodes[lineage.rootId];
        const rootW = quiet(root.id) ? 220 : (root.size?.w ?? (root.kind === "source" ? READING_W : BRANCH_W));
        let x = rootW + 28;
        for (const col of lineage.columns) {
          let y = tops[col.parentId] ?? tops[lineage.rootId];
          for (const card of col.cards) {
            const h = card.full ? Math.max(96, contentHeight(card.id)) : 72;
            tops[card.id] = y;
            outset[card.id] = x;
            y += h + 12;
            lowest = Math.max(lowest, originY + y);
          }
          x += BRANCH_W + 20;
        }
      }
    }
    // Each branch keeps its own width. The plane grows to cover the furthest one, with room to pan past it.
    const reach = (side: "left" | "right") => {
      if (!shown) return 0;
      let n = 0;
      for (const c of children) {
        if (sideOf(c, leftOn) !== side) continue;
        const w = c.size?.w ?? (readingBeside === c.id ? READING_W : BRANCH_W);
        n = Math.max(n, branchSpan(w, c.nudge?.away || 0, readingBeside === c.id));
      }
      if (lineage.rootId && sideOf(allNodes[lineage.rootId], leftOn) === side) n += lineage.columns.length * (BRANCH_W + 36);
      return n;
    };
    const sheetW = Math.max(280, Math.round(pageW || sheet.offsetWidth || 680));
    const sheetH = Math.max(200, Math.round(pageH || sheet.offsetHeight || 560));
    const plane = openPlane({ pageW: sheetW, pageH: sheetH, pageX, pageY, leftReach: reach("left"), rightReach: reach("right"), lowest, viewW, viewH: Math.round(viewH) });
    const next = { tops, outset, threads, leftOn, colSide, colH, scrolls, pane, pageLeft: plane.pageLeft, pageTop: plane.pageTop, planeW: plane.width, planeH: plane.height, sheetW };
    setLayout((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [children, allNodes, sideOf, writing, compact, pageX, pageY, pageW, pageH, zoom, readingBeside, pinned, passageRoot, node.id]);
  const raf = useRef(0);
  // Growing the plane on the left would slide the page. Scroll by the same amount, less whatever
  // the reader just dragged, so a wider branch opens space and a dragged page follows the pointer.
  const placeSeen = useRef<{ pageLeft: number; pageX: number } | null>(null);
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const next = { pageLeft: layout.pageLeft, pageX };
    const prev = placeSeen.current;
    placeSeen.current = next;
    if (!prev || !scroller || !layout.planeW) return;
    const d = (next.pageLeft - prev.pageLeft) - (next.pageX - prev.pageX);
    if (!d) return;
    const box = scroller.querySelector(".zoom-box") as HTMLElement | null;
    const rectH = box?.getBoundingClientRect().height || 0;
    const z = rectH > 0 ? box!.offsetHeight / rectH : 1;
    scroller.scrollLeft = Math.max(0, scroller.scrollLeft + d / (z || 1));
  }, [layout.pageLeft, layout.planeW, pageX]);
  // Zoom keeps the page in the middle of the canvas, so space opens evenly above, below, and to either side.
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || compact) return;
    const center = () => {
      scroller.scrollLeft = Math.max(0, (scroller.scrollWidth - scroller.clientWidth) / 2);
      scroller.scrollTop = Math.max(0, (scroller.scrollHeight - scroller.clientHeight) / 2);
    };
    center();
    // The page's width settles a frame later; center again once it has.
    const id = requestAnimationFrame(center);
    return () => cancelAnimationFrame(id);
  }, [zoom, compact]);
  const scheduleLayout = useCallback(() => { cancelAnimationFrame(raf.current); raf.current = requestAnimationFrame(compute); }, [compute]);
  // The words scroll inside the page. As a linked passage comes into view, its branch appears.
  useEffect(() => {
    const wrap = sheetRef.current;
    const page = wrap?.querySelector(":scope > .sheet");
    if (!page) return;
    page.addEventListener("scroll", scheduleLayout, { passive: true });
    return () => page.removeEventListener("scroll", scheduleLayout);
  }, [scheduleLayout, content.id, writing, originalOn]);
  useLayoutEffect(() => { compute(); }, [compute, editingId, focusId, writing, compact, branchesOpen, layout.leftOn, zoom, pageW, pageH, pageX, pageY, originalOn]);
  // Padding changes resize the canvas, which the ResizeObserver below picks up; a second pass settles it.
  useEffect(() => {
    const ro = new ResizeObserver(scheduleLayout);
    if (canvasRef.current) ro.observe(canvasRef.current);
    if (sheetRef.current) ro.observe(sheetRef.current);
    // The margins appear and disappear (branches shown, writing mode, a narrow window), and branch cards change size
    // (an article opening, a resize): any of these moves where the cards belong.
    if (marginRef.current) ro.observe(marginRef.current);
    if (marginLeftRef.current) ro.observe(marginLeftRef.current);
    cardRefs.current.forEach((el) => ro.observe(el));
    document.fonts?.ready.then(scheduleLayout);
    return () => ro.disconnect();
  }, [scheduleLayout, children, pinned, passageRoot]);

  /* ---------- selection ---------- */
  const readSelection = useCallback(() => {
    if (!canvasRef.current || !sheetRef.current) return;
    if (locked) { setSel(null); return; }
    const info = selectionAnchor(content, sheetRef.current);
    if (!info) { setSel(null); return; }
    const c = canvasRef.current.getBoundingClientRect(), z = zRef.current;
    setSel({ anchor: info.anchor, tx: (info.rect.left + info.rect.width / 2 - c.left) / z, ty: (info.rect.top - c.top) / z, hx: (info.endRect.right - c.left) / z, hy: (info.endRect.top + info.endRect.height / 2 - c.top) / z });
  }, [content, locked]);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const onChange = () => { clearTimeout(t); t = setTimeout(() => { if (matchMedia("(pointer: coarse)").matches) readSelection(); }, 400); };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, [readSelection]);

  /* ---------- branching ---------- */
  /** Show a branch you just made or picked: in the margin on a wide screen, in the sheet on a phone. */
  const reveal = () => { if (compact) setSheetOpen(true); else if (!branchesOpen) setUI({ branchesOpen: true }); };
  const newNote = (anchors: Anchor[], marginY?: number, side?: "left" | "right") => {
    const id = addBranch(tree.id, { kind: "note", title: "Note", parentId: node.id, anchors, body: "", marginY, side });
    setEditingId(id); setFocusId(id);
    reveal();
    return id;
  };
  /** The margin nearest the selection: passages in the left half of the page branch to the left. */
  const sideNear = (x: number): "left" | "right" => {
    const sheet = sheetRef.current, canvas = canvasRef.current;
    if (!sheet || !canvas) return "right";
    const sr = sheet.getBoundingClientRect(), cr = canvas.getBoundingClientRect();
    return x < (sr.left - cr.left + sr.width / 2) / zRef.current ? "left" : "right";
  };
  const act = (a: SelectionAction) => {
    if (!sel) return;
    const an = sel.anchor;
    const side = sideNear(sel.tx);
    /** A branch made from the selection: put it in the margin nearest the passage and show it. */
    const place = (id: string) => { updateNode(id, { side }); setFocusId(id); reveal(); };
    switch (a) {
      case "highlight": addHighlight(node.id, an); break;
      case "note": newNote([an], undefined, side); break;
      case "define": {
        const query = an.quote.replace(/^[^\w]+|[^\w]+$/g, "").slice(0, 80) || an.quote;
        setChooser({ query, anchor: an, x: sel.tx });
        break;
      }
      case "explain": place(branchExplanation(tree.id, node.id, an)); break;
      case "wikipedia": place(branchWikipedia(tree.id, node.id, an)); break;
      case "ask": place(branchAsk(tree.id, node.id, an)); break;
      case "branch": setBranchAt(an); break;
      case "cite": {
        const where = quoteToEssay(tree.id, an, { title: content.title, site: doc?.site });
        if (where === "writing") setUI({ drawer: "understanding", focus: false });
        toast(where === "root" ? "Quoted at the end of your essay, with its source" : "Quoted in your writing, with its source");
        break;
      }
    }
    clearSel();
  };

  /* ---------- threads ---------- */
  const finishThread = (from: Drag["from"], cx: number, cy: number, snapped: Anchor | null) => {
    // The space beside the page ignores the pointer while the thread is out. Flush hit testing once it listens again.
    void canvasRef.current?.offsetWidth;
    // The chapter bar sticks over the top of the plane, so a release there still belongs to the canvas under it.
    const stack = document.elementsFromPoint(cx, cy);
    const el = (stack.find((n) => n === canvasRef.current || canvasRef.current?.contains(n)) as HTMLElement | undefined) ?? (stack[0] as HTMLElement | undefined) ?? null;
    if (!snapped && (!el || !canvasRef.current?.contains(el))) return;
    const card = el?.closest("[data-branch]") as HTMLElement | null;
    const sentence = () => snapped || (sheetRef.current ? sentenceAnchorAt(content, cx, cy, sheetRef.current) : null);
    if (from.anchor) {
      const an = from.anchor;
      if (card) { addAnchor(card.dataset.branch!, an); toast("Linked to that branch"); }
      else if (placeOnPlane(an, el, cx, cy)) { /* the note is left where the pointer stopped */ }
      else if (el?.closest(".sheet") || snapped) {
        const t = sentence();
        if (t && !(t.blockId === an.blockId && t.start < an.end && t.end > an.start)) newNote([an, t]);
      }
      clearSel();
    } else if (from.nodeId && from.relink != null) {
      // A link's end dragged onto another sentence moves the link there.
      const t = sentence();
      if (t) { replaceAnchor(from.nodeId, from.relink, t); toast("Moved the link"); }
    } else if (from.nodeId) {
      const t = sentence();
      if (t) { addAnchor(from.nodeId, t); toast("Linked to the passage"); }
    }
  };
  /**
   * Dropping off the page — beside it, or in the room above or below — starts a linked note there.
   * Returns false when the pointer is still on the words, so a drop on another sentence can link both.
   */
  const placeOnPlane = (anchor: Anchor, el: HTMLElement | null, cx: number, cy: number) => {
    if (compact || !el || !canvasRef.current?.contains(el) || el.closest(".sheet")) return false;
    const canvas = canvasRef.current, sheet = sheetRef.current;
    if (!canvas || !sheet) return false;
    const margin = el.closest(".margin") as HTMLElement | null;
    const p = toCanvas(cx, cy);
    const z = zRef.current || 1;
    const cr = canvas.getBoundingClientRect();
    const sr = sheet.getBoundingClientRect();
    const range = rangeForAnchor(sheet, anchor);
    const pr = range?.getBoundingClientRect();
    const passageY = pr ? (pr.top - cr.top) / z : p.y;
    const { side, nudge } = nudgeForDrop(
      p,
      { left: (sr.left - cr.left) / z, right: (sr.right - cr.left) / z },
      passageY,
      margin ? (margin.dataset.side === "left" ? "left" : "right") : undefined,
    );
    const id = newNote([anchor], undefined, side);
    if (nudge) updateNode(id, { nudge });
    return true;
  };
  /** The sentence under the cursor, and where on the page the thread should meet it. */
  const phraseAt = (clientX: number, clientY: number, nodeId?: string) => {
    const sheet = sheetRef.current;
    const anchor = sheet ? sentenceAnchorAt(content, clientX, clientY, sheet) : null;
    if (!anchor || !sheet) return null;
    const range = rangeForAnchor(sheet, anchor);
    if (!range) return { anchor, x: clientX, y: clientY };
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    const line = rects.reduce<DOMRect | null>((best, r) => (!best || Math.abs(r.top + r.height / 2 - clientY) < Math.abs(best.top + best.height / 2 - clientY) ? r : best), null);
    if (!line) return { anchor, x: clientX, y: clientY };
    const card = nodeId ? canvasRef.current?.querySelector(`[data-branch="${CSS.escape(nodeId)}"]`) : null;
    const onLeft = card?.getAttribute("data-side") === "left";
    return { anchor, x: onLeft ? line.left : line.right, y: Math.min(line.bottom - 1, Math.max(line.top + 1, clientY)) };
  };
  const glowPhrase = (anchor: Anchor | null) => {
    const marks = CSS.highlights;
    if (!marks || typeof Highlight === "undefined") return;
    if (!anchor || !sheetRef.current) { marks.delete("rd-link"); return; }
    const range = rangeForAnchor(sheetRef.current, anchor);
    if (range) marks.set("rd-link", new Highlight(range));
    else marks.delete("rd-link");
  };
  /** Drag a thread. Cards get out of the way so the cursor lands on the words, and the line settles on the sentence. */
  const trackThread = (from: Drag["from"], x1: number, y1: number) => {
    canvasRef.current?.classList.add("threading");
    let snapped: Anchor | null = null;
    let frame = 0;
    let last: PointerEvent | null = null;
    const paint = () => {
      frame = 0;
      const ev = last;
      if (!ev) return;
      const hit = phraseAt(ev.clientX, ev.clientY, from.nodeId);
      snapped = hit?.anchor ?? null;
      glowPhrase(snapped);
      const p = hit ? toCanvas(hit.x, hit.y) : toCanvas(ev.clientX, ev.clientY);
      setDrag({ from, x1, y1, x2: p.x, y2: p.y });
    };
    const move = (ev: PointerEvent) => {
      last = ev;
      if (from.anchor) followCursor(ev.clientX, ev.clientY, paint);
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (frame) cancelAnimationFrame(frame);
      stopPan();
      const hit = phraseAt(ev.clientX, ev.clientY, from.nodeId);
      canvasRef.current?.classList.remove("threading");
      glowPhrase(null);
      setDrag(null);
      setDropOn(false);
      finishThread(from, ev.clientX, ev.clientY, hit?.anchor ?? snapped);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  const startThread = (from: Drag["from"], x1: number, y1: number, e: RPointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    // Pulling a thread from a passage needs somewhere to land: open the margin.
    if (from.anchor && !compact && !branchesOpen) setUI({ branchesOpen: true });
    setDrag({ from, x1, y1, x2: x1, y2: y1 });
    trackThread(from, x1, y1);
  };

  /** True when the pointer is over the current text selection (so a drag can pull it onto the plane). */
  const pointerInSelection = (clientX: number, clientY: number) => {
    const s = window.getSelection();
    if (!s || s.isCollapsed || s.rangeCount === 0) return false;
    const rects = s.getRangeAt(0).getClientRects();
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (clientX >= r.left - 2 && clientX <= r.right + 2 && clientY >= r.top - 2 && clientY <= r.bottom + 2) return true;
    }
    return false;
  };

  /** After selecting, drag the selection onto the open plane beside the page to start a linked note. */
  const onSheetPointerDown = (e: RPointerEvent) => {
    if (locked || writing || e.button !== 0 || !sel) return;
    if ((e.target as HTMLElement).closest("button, a, input, textarea, .sel-toolbar, .thread-handle")) return;
    if (!pointerInSelection(e.clientX, e.clientY)) return;
    // Own the gesture: stop the browser starting an HTML5 text-drag that would skip pointerup.
    e.preventDefault();
    const an = sel.anchor;
    const startX = e.clientX, startY = e.clientY;
    let started = false;
    const draw = (clientX: number, clientY: number) => {
      const p = toCanvas(clientX, clientY);
      setDrag((d) => (d ? { ...d, x2: p.x, y2: p.y } : d));
    };
    const move = (ev: PointerEvent) => {
      ev.preventDefault();
      const dx = ev.clientX - startX, dy = ev.clientY - startY;
      if (!started && dx * dx + dy * dy < 64) return;
      if (!started) {
        started = true;
        if (!compact && !branchesOpen) setUI({ branchesOpen: true });
        canvasRef.current?.classList.add("threading");
        const p = toCanvas(startX, startY);
        setDrag({ from: { anchor: an }, x1: p.x, y1: p.y, x2: p.x, y2: p.y });
      }
      followCursor(ev.clientX, ev.clientY, () => draw(ev.clientX, ev.clientY));
      draw(ev.clientX, ev.clientY);
    };
    const end = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      stopPan();
      canvasRef.current?.classList.remove("threading");
      setDrag(null);
      setDropOn(false);
      if (!started) return;
      finishThread({ anchor: an }, ev.clientX, ev.clientY, null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  /** Grab the dot where a thread meets the page: drag it to another sentence to move the link, or click it to unlink. */
  const [linkMenu, setLinkMenu] = useState<{ nodeId: string; ai: number; x: number; y: number } | null>(null);
  const grabLink = (t: Thread, e: RPointerEvent) => {
    if (locked || t.ai == null) return;
    e.preventDefault(); e.stopPropagation();
    const x0 = e.clientX, y0 = e.clientY;
    let moved = false;
    const from = { nodeId: t.annId, relink: t.ai };
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      if (!moved) { moved = true; canvasRef.current?.classList.add("threading"); }
      const hit = phraseAt(ev.clientX, ev.clientY, t.annId);
      glowPhrase(hit?.anchor ?? null);
      const p = hit ? toCanvas(hit.x, hit.y) : toCanvas(ev.clientX, ev.clientY);
      setDrag({ from, x1: t.x2, y1: t.y2, x2: p.x, y2: p.y });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      const hit = moved ? phraseAt(ev.clientX, ev.clientY, t.annId) : null;
      canvasRef.current?.classList.remove("threading");
      glowPhrase(null);
      setDrag(null);
      if (moved) finishThread(from, ev.clientX, ev.clientY, hit?.anchor ?? null);
      else setLinkMenu({ nodeId: t.annId, ai: t.ai!, x: t.x1, y: t.y1 + 8 });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /* ---------- jumping and focusing ---------- */
  const jumpTo = (blockId: string, block: ScrollLogicalPosition = "center") => {
    const el = document.getElementById(`block-${blockId}`);
    if (!el) return;
    el.scrollIntoView({ block, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    setFlash(blockId); setTimeout(() => setFlash(null), 1600);
  };
  // A link in your writing or the notebook asked for a passage on this card: scroll to it once the card has slid into place.
  const jumpReq = useStore((s) => (s.ui.jumpTo?.nodeId === node.id ? s.ui.jumpTo.blockId : null));
  useEffect(() => {
    if (!jumpReq) return;
    const t = setTimeout(() => { jumpTo(jumpReq); setUI({ jumpTo: null }); }, 380);
    return () => clearTimeout(t);
  }, [jumpReq]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Open a branch from the collection: scroll its passage onto the page, where its card then appears. */
  const openFromCollection = (c: TreeNode) => {
    const blockId = c.anchors[0]?.blockId;
    const page = sheetRef.current?.querySelector(":scope > .sheet");
    const el = blockId ? page?.querySelector(`[data-block="${CSS.escape(blockId)}"]`) : null;
    if (el) el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    focusBranch(c.id);
  };
  const focusBranch = (id: string) => {
    setFocusId(id);
    setPinned(id);
    reveal();
    if (compact) return;
    requestAnimationFrame(() => cardRefs.current.get(id)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };

  /* ---------- contents ---------- */
  /** Which part of the book is at the top of the card, so the contents can show where you are. */
  const tocRaf = useRef(0);
  const trackContents = useCallback(() => {
    cancelAnimationFrame(tocRaf.current);
    tocRaf.current = requestAnimationFrame(() => {
      // The words move inside the page. Panning the canvas does not change which part you're reading.
      const page = sheetRef.current?.querySelector(":scope > .sheet") as HTMLElement | null;
      const box = page ?? scrollRef.current;
      if (!box) return;
      const r = box.getBoundingClientRect();
      const room = box.scrollHeight - box.clientHeight;
      setProgress(room > 0 ? Math.min(1, box.scrollTop / room) : 1);
      const atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
      const line = atEnd ? r.bottom - 8 : r.top + 48;
      // The branch nearest this line stays full. Its own branches are drawn beside it. Scrolling to another passage lets the previous cluster fade.
      const sheet = sheetRef.current;
      if (sheet && page) {
        let bestId: string | null = null;
        let bestDist = Infinity;
        for (const c of kidsRef.current) {
          for (const a of c.anchors) {
            const m = markFor(sheet, c.id, a.blockId);
            if (!m) continue;
            const mr = m.getBoundingClientRect();
            if (mr.bottom < r.top + 2 || mr.top > r.bottom - 2) continue;
            const dist = Math.abs(mr.top + mr.height / 2 - line);
            if (dist < bestDist) { bestDist = dist; bestId = c.id; }
          }
        }
        if (bestId) setPassageRoot((prev) => { if (prev && prev !== bestId) setPinned(null); return bestId; });
      }
      if (!toc.length) return;
      // The part nearest the top of the page, not one that has already scrolled far above it.
      let here: string | null = null;
      let best = Infinity;
      for (const t of toc) {
        const el = document.getElementById(`block-${t.blockId}`);
        if (!el) continue;
        const dist = line - el.getBoundingClientRect().top;
        if (dist >= -8 && dist < best) { best = dist; here = t.blockId; }
      }
      setTocHere(currentEntry(content.blocks, toc, here ?? toc[0].blockId));
    });
  }, [toc, content.blocks]);
  useEffect(() => { trackContents(); }, [trackContents]);
  useEffect(() => {
    const page = sheetRef.current?.querySelector(":scope > .sheet");
    if (!page) return;
    page.addEventListener("scroll", trackContents, { passive: true });
    return () => page.removeEventListener("scroll", trackContents);
  }, [trackContents, content.id, writing, originalOn]);
  /** Summaries of each part, keyed by the block the part starts on. */
  const summaries = useMemo(() => {
    const m: Record<string, TreeNode[]> = {};
    children.forEach((c) => { if (c.summary && c.anchors[0]) (m[c.anchors[0].blockId] ||= []).push(c); });
    return m;
  }, [children]);
  /** Write a summary of a part (or the whole source when it has no parts). An existing one opens instead. */
  const summarise = (blockId: string | null) => {
    const b = content.blocks.find((x) => x.id === blockId) || content.blocks[0];
    if (!b) return;
    const existing = summaries[b.id]?.[0];
    if (existing) { setUI({ popup: existing.id }); return; }
    const part = toc.find((t) => t.blockId === b.id)?.title;
    const id = addBranch(tree.id, {
      kind: "note", summary: true, title: `Summary: ${part || content.title}`.slice(0, 120), parentId: node.id, body: "",
      anchors: [{ docId: node.id, blockId: b.id, start: 0, end: b.text.length, quote: b.text, page: b.page }],
    });
    document.getElementById(`block-${b.id}`)?.scrollIntoView({ block: "start", behavior: "auto" });
    setUI({ popup: id });
  };
  const partIndex = toc.findIndex((t) => t.blockId === tocHere);
  const part = partIndex >= 0 ? toc[partIndex] : null;
  const jumpToPart = (blockId: string) => {
    jumpTo(blockId, "start");
    setTocHere(blockId);
    if (compact) setTocOpen(false);
  };

  /* ---------- marks ---------- */
  const markInfo = (t: EventTarget) => {
    const m = (t as HTMLElement).closest?.("mark[data-ann]") as HTMLElement | null;
    return m ? { m, ids: m.dataset.ann!.split(" "), kind: m.dataset.kind } : null;
  };
  const onSheetOver = (e: RMouseEvent) => { const i = markInfo(e.target); if (i) setHotId(i.ids.find((id) => allNodes[id]) || i.ids[0]); };
  const onSheetOut = (e: RMouseEvent) => { if (markInfo(e.target)) setHotId(null); };
  const onSheetClick = (e: RMouseEvent) => {
    if (window.getSelection()?.toString().trim()) return;
    const i = markInfo(e.target); if (!i) return;
    const branch = i.ids.map((id) => allNodes[id]).find(Boolean);
    const link = i.ids.find((id) => id.startsWith("link|"));
    if (branch?.kind === "source") { focusBranch(branch.id); return; }
    if (branch) { focusBranch(branch.id); return; }
    if (link) {
      const [, blockId, start, ...rest] = link.split("|");
      const href = rest.join("|");
      // A quotation's source: open that source at the quoted passage.
      const cite = parseCite(href);
      if (cite) { setUI({ goPassage: cite }); return; }
      if (href.startsWith("#")) { jumpTo(href.slice(1), "start"); return; }
      if (e.metaKey || e.ctrlKey || locked) { if (locked && children.some((c) => c.url === href)) { onOpen(children.find((c) => c.url === href)!.id); return; } window.open(href, "_blank", "noopener"); return; }
      const b = content.blocks.find((x) => x.id === blockId)!;
      const l = b.links!.find((x) => x.start === Number(start))!;
      const anchor: Anchor = { docId: node.id, blockId, start: l.start, end: l.end, quote: b.text.slice(l.start, l.end), page: b.page };
      // Links open in the reader over the workspace; one you've already kept opens as its card.
      const existing = children.find((c) => c.url === href);
      if (existing) onOpen(existing.id);
      else setUI({ reader: { url: href, title: anchor.quote, treeId: tree.id, parentId: node.id, anchor: locked ? null : anchor } });
      return;
    }
    const hl = i.ids.find((id) => allHighlights.some((h) => h.id === id));
    if (hl && !locked) { const r = i.m.getBoundingClientRect(), p = toCanvas(r.left, r.bottom); setHlMenu({ id: hl, x: clamp(p.x, 8, canvasW() - 220), y: p.y + 6 }); }
  };

  /* ---------- margin: click, paste, drop ---------- */
  const onMarginClick = (side: "left" | "right") => (e: RMouseEvent) => {
    if (locked || (e.target as HTMLElement).closest("[data-branch]")) return;
    if (sel) { newNote([sel.anchor], undefined, side); clearSel(); return; }
    setCaretY(toCanvas(e.clientX, e.clientY).y); setCaretSide(side);
    (side === "left" ? marginLeftRef : marginRef).current?.focus();
  };
  const addClipping = (data: NonNullable<ReturnType<typeof readTransfer>>, anchor: Anchor | null, y: number | null, side: "left" | "right" = "right") => {
    const id = addBranch(tree.id, {
      kind: "clipping", title: noteTitle(data.text), parentId: node.id, anchors: anchor ? [anchor] : [], side,
      clip: { text: data.text, source: data.source }, body: "", marginY: anchor ? undefined : y ?? (scrollRef.current?.scrollTop || 0) + 140,
    });
    setEditingId(id); setFocusId(id); setCaretY(null); clearSel(); reveal();
    toast(data.source.url ? `Clipped from ${data.source.site || "the web"}` : "Clipped. Add a source to the branch.");
  };
  useEffect(() => {
    if (!active) return;
    const onPaste = (e: ClipboardEvent) => {
      if (locked || isTyping(document.activeElement) || !e.clipboardData) return;
      if (!sel && caretY == null && document.activeElement !== marginRef.current && document.activeElement !== marginLeftRef.current) return;
      const data = readTransfer(e.clipboardData);
      if (!data) return;
      e.preventDefault();
      addClipping(data, sel?.anchor || null, caretY, sel ? sideNear(sel.tx) : caretY != null ? caretSide : document.activeElement === marginLeftRef.current ? "left" : "right");
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  });
  const onMarginDragOver = (e: DragEvent) => {
    if (locked) return;
    const t = Array.from(e.dataTransfer.types);
    if (t.includes("text/plain") || t.includes("text/uri-list") || t.includes("application/x-rd-sel")) { e.preventDefault(); setDropOn(true); }
  };
  const onMarginDrop = (side: "left" | "right") => (e: DragEvent) => {
    e.preventDefault(); setDropOn(false);
    if (Array.from(e.dataTransfer.types).includes("application/x-rd-sel") && dragSelRef.current) { newNote([dragSelRef.current], undefined, side); dragSelRef.current = null; clearSel(); return; }
    const data = readTransfer(e.dataTransfer);
    if (data) addClipping(data, null, toCanvas(e.clientX, e.clientY).y, side);
  };

  /* ---------- keyboard (active card only) ---------- */
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(document.activeElement) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") { if (!sel && tocOpen) setTocOpen(false); clearSel(); setHlMenu(null); setCaretY(null); return; }
      const a = SELECTION_KEYS[e.key.toLowerCase()];
      if (sel && a) { e.preventDefault(); act(a); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /* ---------- writing in place ---------- */
  const startWriting = (caret?: number) => {
    if (!writable) return;
    const body = node.body || "";
    setDraft(body);
    caretRef.current = caret ?? body.length;
    clearSel(); setHlMenu(null);
    setWriting(true);
  };
  // Saves as you type; there's nothing to confirm.
  const onDraft = (text: string) => {
    setDraft(text);
    updateNode(node.id, { body: text, title: node.parentId ? noteTitle(text) : node.title });
  };
  // Leaving the text tidies it up and keeps branches and highlights attached to the words they were on.
  const finishWriting = () => {
    const body = draft.trim();
    if (body !== (node.body || "")) updateNode(node.id, { body, title: node.parentId ? noteTitle(body) : node.title });
    const blocks = bodyBlocks(node.id, body);
    for (const c of children) {
      const anchors = c.anchors.map((a) => (a.docId === node.id ? reanchor(blocks, a) : a));
      if (anchors.some((a, i) => a !== c.anchors[i])) updateNode(c.id, { anchors });
    }
    for (const h of highlights) { const a = reanchor(blocks, h.anchor); if (a !== h.anchor) updateHighlight(h.id, a); }
    setWriting(false);
  };
  useLayoutEffect(() => {
    const el = writerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft, writing]);
  useLayoutEffect(() => {
    const el = writerRef.current;
    if (!writing || !el || caretRef.current == null) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(caretRef.current, caretRef.current);
    caretRef.current = null;
  }, [writing]);
  /** A plain click in your writing puts the cursor there; dragging still selects text to branch from. */
  const onSheetMouseUp = (e: RMouseEvent) => {
    const target = e.target as HTMLElement;
    setTimeout(() => {
      readSelection();
      if (!writable || writing || e.button !== 0) return;
      const s = window.getSelection();
      if (s && !s.isCollapsed) return;
      if (target.closest("mark, button, a, input, textarea, .card-head")) return;
      const blockEl = target.closest("[data-block]") as HTMLElement | null;
      if (blockEl && s?.anchorNode && blockEl.contains(s.anchorNode)) {
        const r = document.createRange();
        r.setStart(blockEl, 0); r.setEnd(s.anchorNode, s.anchorOffset);
        const index = content.blocks.findIndex((b) => b.id === blockEl.dataset.block);
        startWriting(bodyOffset(node.body || "", index, r.toString().length));
      } else startWriting();
    }, 0);
  };

  const lineage = lineageOf(allNodes, node.id, pinned ?? passageRoot);
  const cardsOn = (side: "left" | "right") => {
    const ids = new Set<string>();
    for (const c of children) if (sideOf(c, layout.leftOn) === side && layout.tops[c.id] != null) ids.add(c.id);
    const root = lineage.rootId ? allNodes[lineage.rootId] : undefined;
    if (root && sideOf(root, layout.leftOn) === side) {
      for (const col of lineage.columns) for (const card of col.cards) if (layout.tops[card.id] != null) ids.add(card.id);
    }
    return [...ids].map((id) => allNodes[id]).filter((n): n is TreeNode => !!n)
      .sort((a, b) => (layout.tops[a.id] - layout.tops[b.id]) || ((layout.outset[a.id] || 0) - (layout.outset[b.id] || 0)));
  };
  const drawBranch = (c: TreeNode) => (
    <BranchCard key={c.id} {...branchProps(c)} side={lineage.rootId && c.parentId !== node.id ? sideOf(allNodes[lineage.rootId], layout.leftOn) : sideOf(c, layout.leftOn)}
      top={layout.tops[c.id]} outset={layout.outset[c.id] || 0}
      quiet={lineage.full.size > 0 && !lineage.full.has(c.id) && editingId !== c.id && focusId !== c.id && c.anchors.length > 0} nest={c.parentId !== node.id}
      onPick={() => { setPinned(c.id); setFocusId(c.id); }}
      setRef={(el) => { if (el) cardRefs.current.set(c.id, el); else cardRefs.current.delete(c.id); }} />
  );
  const branchProps = (c: TreeNode) => ({
    node: c, track: trackOf(c, allNodes), editing: editingId === c.id, focused: focusId === c.id, hot: hotId === c.id, childCount: grandCounts[c.id] || 0,
    // Sources open as the next card; everything else opens over the workspace to read and type into.
    onOpen: () => (c.kind === "source" ? onOpen(c.id) : setUI({ popup: c.id })),
    onRead: (url: string) => setUI({ reader: { url, treeId: tree.id, parentId: node.id, anchor: c.anchors[0] || null } }),
    reading: readingBeside === c.id,
    column: layout.colSide && readingBeside === c.id ? layout.colH : undefined,
    pane: layout.pane,
    scrollWithin: layout.scrolls[c.id],
    paperKids: kidsByParent.get(c.id) ?? EMPTY_KIDS,
    onHover: (on: boolean) => setHotId(on ? c.id : null),
    onEdit: () => { setEditingId(c.id); setFocusId(c.id); },
    onDone: () => setEditingId(null),
    locked,
    onAsk: () => setUI({ drawer: "ask", pendingQuote: c.anchors[0] || null, focus: false }),
    onThreadStart: (e: RPointerEvent) => { const p = toCanvas(e.clientX, e.clientY); startThread({ nodeId: c.id }, p.x, p.y, e); },
    onJump: jumpTo,
    onResize: scheduleLayout,
  });

  const kindLabel = node.parentId ? KIND_LABEL[node.kind] : "Seed";
  const meta = doc ? [doc.site, doc.authors, doc.format !== "web" ? doc.format.toUpperCase() : "", doc.pages > 1 ? plural(doc.pages, "page") : ""].filter(Boolean).join(" · ") : node.kind === "note" ? "Your writing" : "";
  const url = node.url || doc?.url;
  const header = (
    <header className="card-head">
      <div className="card-kicker mono-label"><span className={`kdot k-${node.kind}`} />{kindLabel}{meta ? <span className="muted"> · {meta}</span> : null}{locked && <span className="muted card-locked"> · <Lock size={11} aria-hidden />Locked</span>}</div>
      <h1 className="serif">{node.kind === "definition" || node.kind === "explanation" ? node.title : content.title}</h1>
      <div className="card-actions">
        {url && <a className="btn btn-ghost btn-sm" href={url} target="_blank" rel="noopener"><ExternalLink size={13} />Original</a>}
      </div>
      {doc?.warning && <p className="card-warning"><AlertTriangle size={13} />{doc.warning}</p>}
    </header>
  );

  return (
    <section className={`card${active ? " active" : ""}`} data-testid="card" data-coach={index === 0 ? "card" : undefined} data-node={node.id} aria-label={content.title} onMouseDownCapture={onActivate} onFocusCapture={onActivate}>
      <button className="spine" onClick={onSpine} aria-label={`Go to card ${index + 1}: ${content.title}`} title={content.title}>
        <span className="spine-n tabular">{index + 1}</span>
        <span className="spine-title">{content.title}</span>
      </button>
      {onClose && <button className="card-close icon-btn" aria-label="Close this card and the ones after it" onClick={onClose}><X size={15} /></button>}
      <div className={`card-tools${onClose ? " beside-close" : ""}`}>
        {toc.length > 0 && (
          <button className={`card-tool${tocOpen ? " on" : ""}`} aria-pressed={tocOpen} aria-label="Contents" title="Contents" onClick={() => setTocOpen((o) => !o)}>
            <ListTree size={15} aria-hidden />
          </button>
        )}
        {!compact && <BranchCollection nodes={children} onOpen={openFromCollection} />}
        {!compact && (
          <button className={`card-tool${branchesOpen ? " on" : ""}`} aria-pressed={branchesOpen} data-testid="branches-toggle"
            aria-label={`${branchesOpen ? "Hide" : "Show"} branches${children.length ? ` (${children.length})` : ""}`} title={branchesOpen ? "Hide branches" : "Show branches"}
            onClick={() => setUI({ branchesOpen: !branchesOpen })}>
            <GitBranch size={15} aria-hidden />{children.length > 0 && <span className="tabular">{children.length}</span>}
          </button>
        )}
      </div>
      {tocOpen && toc.length > 0 && <ContentsPanel entries={toc} current={tocHere} summaries={summaries} locked={locked} onJump={jumpToPart} onSummarise={summarise} onOpenSummary={(id) => setUI({ popup: id })} onClose={() => setTocOpen(false)} />}
      <div className="card-scroll" ref={scrollRef} onScroll={() => { setHlMenu(null); trackContents(); if (layout.colSide) scheduleLayout(); }}
        onWheel={(e) => {
          // A sideways swipe slides between cards once this page has no further room to scroll.
          if (e.ctrlKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
          const el = e.currentTarget;
          const max = el.scrollWidth - el.clientWidth;
          const next = el.scrollLeft + e.deltaX;
          if (next >= 0 && next <= max) return;
          const stack = el.closest(".stack") as HTMLElement | null;
          if (!stack) return;
          stack.scrollLeft += e.deltaX;
        }}>
        {doc && (
          <div className="chapter-bar" data-testid="chapter-bar">
            {toc.length > 0 && <button className="icon-btn" aria-label="Previous part" disabled={partIndex <= 0} onClick={() => jumpToPart(toc[partIndex - 1].blockId)}><ChevronLeft size={15} /></button>}
            <span className="chapter-name serif">{part?.title || content.title}</span>
            {toc.length > 0 && <button className="icon-btn" aria-label="Next part" disabled={partIndex >= toc.length - 1} onClick={() => jumpToPart(toc[Math.max(0, partIndex + 1)].blockId)}><ChevronRight size={15} /></button>}
            <span className="flex1" />
            {doc.hasOriginal && (
              <span data-testid="view-original"><Segmented size="sm" label="Show as" value={originalOn ? "original" : "text"} onChange={(v) => setOriginal(v === "original")}
                options={[{ value: "text", label: "Text" }, { value: "original", label: "Original" }]} /></span>
            )}
            <span className="muted small tabular" aria-label="Progress">{Math.round(progress * 100)}%</span>
            {!locked && <button className="btn btn-ghost btn-sm" onClick={() => summarise(part?.blockId ?? null)}>
              <NotebookPen size={13} />{summaries[part?.blockId ?? content.blocks[0]?.id]?.length ? "Your summary" : toc.length ? "Summarise this section" : "Summarise"}
            </button>}
            <span className="chapter-progress" style={{ transform: `scaleX(${progress})` }} aria-hidden />
          </div>
        )}
        {node.kind === "source" && !doc ? (
          <div className="card-loading">
            {header}
            {node.pending ? <p className="muted"><span className="thinking"><i /><i /><i /></span> Opening {node.url}…</p>
              : <div className="card-failed"><p>{node.error || "This page didn't finish opening."}</p><div className="row"><button className="btn btn-secondary btn-sm" onClick={() => loadUrl(node.id)}><RotateCw size={13} />Try again</button>{url && <a className="btn btn-ghost btn-sm" href={url} target="_blank" rel="noopener"><ExternalLink size={13} />Open in browser</a>}</div></div>}
          </div>
        ) : (
          <div className="zoom-stage">
          <div className="zoom-box" style={{ ...(zoom !== 1 ? { zoom } : {}), ...(pageW ? { "--sheet-w": `${pageW}px` } : {}), ...(pageH ? { "--page-h": `${pageH}px` } : {}), ...(frameW ? { width: frameW } : {}) } as CSSProperties}>
          <div className={`canvas${!compact ? " open" : ""}${branchesOpen && !compact ? " with-margin" : ""}${layout.colSide ? ` col-${layout.colSide}` : ""}`} ref={canvasRef}
            style={!compact && layout.planeW ? { width: layout.planeW, height: layout.planeH, "--page-left": `${layout.pageLeft}px`, "--page-top": `${layout.pageTop}px`, "--sheet-w": `${layout.sheetW}px` } as CSSProperties : undefined}
            onMouseDown={(e) => {
              const t = e.target as HTMLElement;
              if (t.closest(".sheet") && !t.closest("mark") && !pointerInSelection(e.clientX, e.clientY)) setSel(null);
              if (!t.closest(".hl-menu")) setHlMenu(null);
              if (!t.closest(".link-menu")) setLinkMenu(null);
              if (!t.closest("[data-branch]")) setFocusId(null);
            }}>
            <aside className={`margin margin-left${dropOn ? " drop-on" : ""}${drag?.from.anchor ? " drop-target" : ""}`} ref={marginLeftRef} tabIndex={-1} data-testid="margin" data-side="left"
              aria-label="Branches on the left" onClick={onMarginClick("left")} onDragOver={onMarginDragOver} onDragLeave={() => setDropOn(false)} onDrop={onMarginDrop("left")}>
              {(drag?.from.anchor || dropOn) && <div className="margin-drop-hint">Drop to add a note</div>}
              {caretY != null && caretSide === "left" && <div className="margin-caret" style={{ top: caretY }}>Paste (⌘V) or drop a clipping here</div>}
              {cardsOn("left").map(drawBranch)}
            </aside>

            <div className={`sheet-wrap${writable ? " writable" : ""}${doc && (doc.type === "book" || toc.length > 2) ? " bookish" : ""}${livePage ? " page-moving" : ""}`} ref={sheetRef}
              onMouseUp={onSheetMouseUp}
              onPointerDown={onSheetPointerDown}
              onMouseOver={onSheetOver} onMouseOut={onSheetOut} onClick={onSheetClick}
              onDragStart={(e) => { if (sel) { dragSelRef.current = sel.anchor; e.dataTransfer.setData("application/x-rd-sel", "1"); } }}>
              {!compact && (<>
                <button className="page-grip" data-testid="page-grip" aria-label="Move the page (double-click to centre it)" title="Drag to move the page · double-click to centre"
                  onPointerDown={startPageDrag("move")} onDoubleClick={() => setUI({ sheetShift: 0, sheetLift: 0 })}><GripHorizontal size={14} /></button>
                <button className="page-edge" data-testid="page-edge" aria-label="Make the page wider or narrower (double-click to reset)" title="Drag to resize the page · double-click to reset"
                  onPointerDown={startPageDrag("size")} onDoubleClick={() => setUI({ sheetWidth: undefined, sheetShift: 0 })} />
                <button className="page-foot" data-testid="page-foot" aria-label="Make the page taller or shorter (double-click to reset)" title="Drag to change the page height · double-click to reset"
                  onPointerDown={startPageDrag("height")} onDoubleClick={() => setUI({ sheetHeight: undefined })} />
              </>)}
              {writing ? (
                <article className="sheet writing">
                  {header}
                  <textarea ref={writerRef} className="body-editor serif" autoFocus value={draft} onChange={(e) => onDraft(e.target.value)} onBlur={finishWriting} aria-label="Your writing"
                    placeholder="Write the idea in your own words. Blank lines start new paragraphs; you can branch from any sentence afterwards."
                    onKeyDown={(e) => { if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) { e.preventDefault(); e.currentTarget.blur(); } }} />
                  <p className="muted small writing-hint">Saved as you type. Click outside the text, or press Esc, to highlight and branch.</p>
                </article>
              ) : (
                <>
                  {originalOn && doc ? <OriginalPages doc={doc} marks={marks} hotId={hotId || focusId} header={header} />
                    : doc?.articleHtml ? (
                      <article className="sheet wiki-sheet" aria-label={content.title}>
                        {header}
                        <WikiArticle html={doc.articleHtml} blocks={content.blocks} marks={marks} hotId={hotId || focusId} flashBlockId={flash} onLink={openWikiLink} />
                      </article>
                    ) : <DocumentSheet content={content} marks={marks} hotId={hotId || focusId} flashBlockId={flash} showPages={!!doc && doc.pages > 1 && doc.format !== "epub"} header={header} />}
                  {writable && <button className="write-tail" onClick={() => startWriting()}>Keep writing…</button>}
                </>
              )}
            </div>

            <aside className={`margin margin-right${dropOn ? " drop-on" : ""}${drag?.from.anchor ? " drop-target" : ""}`} ref={marginRef} tabIndex={-1} data-testid="margin" data-side="right" data-coach={index === 0 ? "margin" : undefined}
              aria-label="Branches" onClick={onMarginClick("right")} onDragOver={onMarginDragOver} onDragLeave={() => setDropOn(false)} onDrop={onMarginDrop("right")}>
              {children.length === 0 && caretY == null && !drag && <p className="margin-empty">Select any text to branch from it: a note, a definition, another source. Drag the selection above, below, or to either side, or paste something here.</p>}
              {(drag?.from.anchor || dropOn) && <div className="margin-drop-hint">Drop to add a note</div>}
              {caretY != null && caretSide === "right" && <div className="margin-caret" style={{ top: caretY }}>Paste (⌘V) or drop a clipping here</div>}
              {cardsOn("right").map(drawBranch)}
            </aside>

            <ThreadLayer threads={layout.threads} hotId={hotId || focusId} drag={drag} onGrab={locked ? undefined : grabLink} />
            {drag?.from.anchor && drag.y2 < layout.pageTop - 4 && <div className="plane-drop-hint" style={{ left: drag.x2, top: drag.y2 }}>Drop to add a note above</div>}
            {drag?.from.anchor && drag.y2 > layout.pageTop + (sheetRef.current?.offsetHeight || 0) + 4 && <div className="plane-drop-hint" style={{ left: drag.x2, top: drag.y2 }}>Drop to add a note below</div>}
            {linkMenu && (
              <div className="popover hl-menu link-menu" data-testid="link-menu" style={{ left: linkMenu.x, top: linkMenu.y }}>
                <p className="muted small">Drag the dot onto another sentence to move this link.</p>
                <button onClick={() => { focusBranch(linkMenu.nodeId); setLinkMenu(null); }}>Show the branch</button>
                <button className="danger" onClick={() => { removeAnchor(linkMenu.nodeId, linkMenu.ai, layout.tops[linkMenu.nodeId]); setLinkMenu(null); toast("Unlinked. The branch stays beside the page."); }}>Unlink from this passage</button>
              </div>
            )}

            {sel && !drag && (
              <>
                <SelectionToolbar x={clamp(sel.tx, 200, canvasW() - 200)} y={Math.max(4, sel.ty - 50)} onAction={act} />
                <button className="thread-handle sel-handle" data-testid="thread-handle" style={{ left: sel.hx + 4, top: sel.hy - 6 }}
                  aria-label="Drag around the page to write a linked note" title="Drag above, below, or to either side. The canvas follows the pointer."
                  onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => startThread({ anchor: sel.anchor }, sel.hx + 10, sel.hy, e)} />
              </>
            )}
            {hlMenu && (
              <div className="popover hl-menu" style={{ left: hlMenu.x, top: hlMenu.y }}>
                <button onClick={() => { const h = allHighlights.find((x) => x.id === hlMenu.id); if (h) { removeHighlight(h.id); newNote([h.anchor]); } setHlMenu(null); }}>Add a note</button>
                <button onClick={() => { const h = allHighlights.find((x) => x.id === hlMenu.id); if (h) { setBranchAt(h.anchor); } setHlMenu(null); }}>Branch from here…</button>
                <button className="danger" onClick={() => { removeHighlight(hlMenu.id); setHlMenu(null); }}>Remove highlight</button>
              </div>
            )}
          </div>
          </div>
          </div>
        )}
      </div>

      {compact && children.length > 0 && !sheetOpen && <button className="branches-fab" onClick={() => setSheetOpen(true)}>{plural(children.length, "branch", "branches")}</button>}
      {compact && sheetOpen && (
        <div className="bottom-sheet" role="dialog" aria-label="Branches">
          <div className="bs-head"><span className="serif">Branches</span><span className="muted">{content.title}</span><button className="icon-btn" aria-label="Close" onClick={() => setSheetOpen(false)}><X size={16} /></button></div>
          <div className="bs-list">{children.map((c) => <BranchCard key={c.id} {...branchProps(c)} inline onOpen={() => { setSheetOpen(false); onOpen(c.id); }} />)}</div>
        </div>
      )}

      {branchAt && <AddDialog mode="branch" anchor={branchAt} onClose={() => setBranchAt(null)} onCreated={(id) => { setBranchAt(null); onOpen(id); }} treeId={tree.id} parentId={node.id} />}
      {chooser && (
        <ArticleChooser
          query={chooser.query}
          treeId={tree.id}
          parentId={node.id}
          anchor={chooser.anchor}
          onClose={() => setChooser(null)}
          onPicked={(id, openAsCard) => {
            const x = chooser.x;
            setChooser(null);
            updateNode(id, { side: sideNear(x) });
            setFocusId(id);
            const n = useStore.getState().nodes[id];
            if (n?.kind === "definition" && !n.body) setEditingId(id);
            reveal();
            if (openAsCard) onOpen(id);
          }}
        />
      )}
    </section>
  );
}
