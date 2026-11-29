// A branch in a card's margin. A source is read in the card; Open is what puts it in the trail. Anything else opens over the workspace.
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as RPointerEvent } from "react";
import { ArrowLeftRight, ArrowRight, ExternalLink, MessageCircle, Pencil, RotateCw, Sparkles, Trash2, Unlink } from "lucide-react";
import type { Anchor, Depth, Track, TreeNode } from "../../data/types";
import { TRACK_LABEL, otherTrack, trackOf } from "../../lib/tracks";
import { selectionAnchor } from "../../lib/anchors";
import { toast } from "../../lib/toast";
import { useStore } from "../../store/useStore";
import { Markdown, Segmented, SourceChip } from "../ui";
import { siteName } from "../../lib/clipboard";
import { quoteToEssay, explainNode, loadUrl, noteTitle, runAsk, runExplain, branchAsk, branchDefinition, branchExplanation, branchWikipedia } from "../../lib/actions";
import { isTyping } from "../../lib/hooks";
import { resizeCard, type Corner } from "../../lib/cardGesture";
import type { PaperLayout } from "../../lib/paperBranches";
import { clamp, plural } from "../../lib/util";
import { segments, type MarkSpec } from "../reader/DocumentSheet";
import { WikiArticle } from "../reader/WikiArticle";
import { SELECTION_KEYS, SelectionToolbar, type SelectionAction } from "../reader/SelectionToolbar";
import { AddDialog } from "./AddDialog";
import { BranchCollection } from "./BranchCollection";
import { PaperRail } from "./PaperRail";

export const KIND_LABEL: Record<TreeNode["kind"], string> = { source: "Source", note: "Note", definition: "Definition", explanation: "Claude", clipping: "Clipping" };
/** The look a branch gets on the canvas, its thread and its mark on the page: its kind, with Wikipedia apart from the dictionary. */
export const kindClass = (n: TreeNode) => (n.kind === "definition" && n.defSource?.site === "Wikipedia" ? "wiki" : n.kind);

interface Props {
  node: TreeNode;
  /** Essay or rabbit hole, as worked out for this branch. */
  track?: Track | null;
  top?: number;
  /** Which margin it's in: it grows away from the page when you stretch it. */
  side?: "left" | "right";
  inline?: boolean;
  editing: boolean;
  /** The tree is locked: show the branch, but offer nothing that changes it. */
  locked?: boolean;
  focused: boolean;
  hot: boolean;
  childCount: number;
  setRef?: (el: HTMLDivElement | null) => void;
  onOpen: () => void;
  /** Open a web address (e.g. a definition's Wikipedia page) in the reader over the workspace. */
  onRead?: (url: string) => void;
  /** Sources: open (or close) the article right here in the margin, beside the page you're writing on. */
  onReadBeside?: () => void;
  /** The article is open in this card. */
  reading?: boolean;
  /** Set when the card stands in its own reading column beyond the margin: its height, to fill the window. */
  column?: number;
  /** The reading pane, in page units. A margin card never grows taller than this. */
  pane?: number;
  /** Set when the card is taller than the room beside its passage: it keeps this height and scrolls inside. */
  scrollWithin?: number;
  onHover: (on: boolean) => void;
  onEdit: () => void;
  onDone: () => void;
  onAsk: () => void;
  onThreadStart: (e: RPointerEvent) => void;
  onJump: (blockId: string) => void;
  onResize: () => void;
  /** Branches that grew from this paper. They stay beside it while the paper scrolls. */
  paperKids?: TreeNode[];
  /** Shrunk to its title. The passage you're reading, and what grew from it, stay full. */
  quiet?: boolean;
  /** Grew from a branch on this page, so it sits out beside that branch instead of on a new page. */
  nest?: boolean;
  /** How far out from the page this card steps, in page units. */
  outset?: number;
  /** Bring this branch's cluster forward. Does not open a new page. */
  onPick?: () => void;
}

export function BranchCard({ node: n, track, top, side = "right", inline, editing, locked, focused, hot, childCount, setRef, onOpen, onRead, column, pane, scrollWithin, onHover, onEdit, onDone, onAsk, onThreadStart, onJump, onResize, paperKids = [], quiet, nest, outset = 0, onPick }: Props) {
  const { updateNode, removeNode, removeAnchor } = useStore.getState();
  const doc = useStore((s) => (n.docId ? s.docs[n.docId] : undefined));
  // A source shows its article when you open it here, or when you've stretched its card to read in.
  const showArticle = n.kind === "source" && !!doc && !inline && !nest && !quiet;
  const [paperLayout, setPaperLayout] = useState<PaperLayout>("follow");
  const [paperHot, setPaperHot] = useState<string | null>(null);
  const [branchAt, setBranchAt] = useState<Anchor | null>(null);
  const highlights = useStore((s) => s.highlights);
  const paperMarks: MarkSpec[] = [
    ...paperKids.map((k) => ({ id: k.id, kind: kindClass(k), anchors: k.anchors })),
    ...highlights.filter((h) => h.nodeId === n.id).map((h) => ({ id: h.id, kind: "highlight", anchors: [h.anchor] })),
  ];
  const articleRef = useRef<HTMLDivElement>(null);
  const [excerpt, setExcerpt] = useState<{ anchor: Anchor; x: number; y: number } | null>(null);
  const readExcerpt = () => setTimeout(() => {
    const el = articleRef.current, card = elRef.current;
    if (!el || !card || !doc || locked) return;
    const info = selectionAnchor({ id: n.id, blocks: doc.blocks }, el);
    if (!info) { setExcerpt(null); return; }
    const cr = card.getBoundingClientRect();
    const z = cr.height > 0 ? card.offsetHeight / cr.height : 1;
    setExcerpt({ anchor: info.anchor, x: (info.rect.left + info.rect.width / 2 - cr.left) / z, y: (info.rect.top - cr.top) / z });
  }, 0);
  /** The same actions as on the page: a definition, a note, Wikipedia, Claude, or a quote, grown from this paper. */
  const actOnExcerpt = (a: SelectionAction) => {
    if (!excerpt || !doc) return;
    const an = excerpt.anchor;
    const grow = (id: string) => updateNode(id, { side });
    if (a === "cite") {
      const where = quoteToEssay(n.treeId, an, { title: doc.title, site: doc.site });
      if (trackOf(n, useStore.getState().nodes) !== "essay") updateNode(n.id, { track: "essay" });
      if (where === "writing") useStore.getState().setUI({ drawer: "understanding", focus: false });
      toast(where === "root" ? "Quoted at the end of your essay and filed under Essay" : "Quoted in your writing and filed under Essay");
    } else if (a === "highlight") useStore.getState().addHighlight(n.id, an);
    else if (a === "note") useStore.getState().addBranch(n.treeId, { kind: "note", title: "Note", parentId: n.id, anchors: [an], body: "", side });
    else if (a === "define") grow(branchDefinition(n.treeId, n.id, an));
    else if (a === "wikipedia") grow(branchWikipedia(n.treeId, n.id, an));
    else if (a === "explain") grow(branchExplanation(n.treeId, n.id, an));
    else if (a === "ask") grow(branchAsk(n.treeId, n.id, an));
    else if (a === "branch") { setBranchAt(an); window.getSelection()?.removeAllRanges(); setExcerpt(null); return; }
    window.getSelection()?.removeAllRanges(); setExcerpt(null);
  };
  useEffect(() => {
    if (!excerpt || locked) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (isTyping(document.activeElement) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") { window.getSelection()?.removeAllRanges(); setExcerpt(null); return; }
      const action = SELECTION_KEYS[e.key.toLowerCase()];
      if (action) { e.preventDefault(); actOnExcerpt(action); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const showPaperBranch = (id: string) => {
    const kid = paperKids.find((k) => k.id === id);
    const blockId = kid?.anchors[0]?.blockId;
    const block = articleRef.current && blockId ? articleRef.current.querySelector(`[data-block="${CSS.escape(blockId)}"]`) : null;
    if (articleRef.current && block) {
      const y = (block as HTMLElement).offsetTop;
      articleRef.current.scrollTop = Math.max(0, y - articleRef.current.clientHeight / 3);
    }
    setPaperHot(id);
  };
  const elRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const [armed, setArmed] = useState(false);
  const [draft, setDraft] = useState(n.body || "");
  const [src, setSrc] = useState("");
  const [question, setQuestion] = useState("");
  const [liveSize, setLiveSize] = useState<{ w: number; h: number } | null>(null);
  const size = liveSize || n.size;
  /** Stretch the card from whichever corner you grab. The opposite corner stays where it is. */
  const startResize = (corner: Corner) => (e: RPointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const el = elRef.current;
    if (!el) return;
    const x0 = e.clientX, y0 = e.clientY;
    const rect = el.getBoundingClientRect();
    const z = rect.height > 0 ? el.offsetHeight / rect.height : 1;
    const start = { w: el.offsetWidth, h: el.offsetHeight, away: n.nudge?.away || 0, dy: n.nudge?.dy || 0 };
    let next = start;
    const move = (ev: PointerEvent) => {
      next = resizeCard(side, corner, (ev.clientX - x0) / z, (ev.clientY - y0) / z, start);
      setLiveSize({ w: next.w, h: next.h });
      setLiveNudge({ away: next.away, dy: next.dy });
    };
    const up = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      updateNode(n.id, { size: { w: next.w, h: next.h }, nudge: next.away || next.dy ? { away: next.away, dy: next.dy } : undefined });
      setLiveSize(null); setLiveNudge(null); onResize();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /** Drag the card by its top strip: sideways moves it further from (or back towards) the page, up and down moves it along the margin. */
  const [liveNudge, setLiveNudge] = useState<{ away: number; dy: number } | null>(null);
  const nudge = liveNudge || n.nudge;
  const moved = useRef(false);
  const startMove = (e: RPointerEvent) => {
    if (inline || locked || column || e.button !== 0 || (e.target as HTMLElement).closest("button, a, input")) return;
    const x0 = e.clientX, y0 = e.clientY, start = n.nudge || { away: 0, dy: 0 };
    const rect = elRef.current?.getBoundingClientRect();
    const z = rect && rect.height > 0 && elRef.current ? elRef.current.offsetHeight / rect.height : 1;
    let next = start;
    moved.current = false;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - x0) / z, dy = (ev.clientY - y0) / z;
      if (!moved.current && Math.hypot(dx, dy) < 4) return;
      moved.current = true;
      ev.preventDefault();
      next = { away: Math.round(clamp(start.away + dx * (side === "left" ? -1 : 1), -4000, 4000)), dy: Math.round(clamp(start.dy + dy, -4000, 4000)) };
      setLiveNudge(next);
    };
    const up = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      if (moved.current) { updateNode(n.id, { nudge: next.away || next.dy ? next : undefined }); setLiveNudge(null); onResize(); }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  useEffect(() => { if (editing) setDraft(n.body || ""); }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  // A new card is drawn before the margin has placed it (far above the page). Focusing its box then would make the
  // browser scroll the page to the top, so wait until it's in place, focus without scrolling, and bring it into view gently.
  const askRef = useRef<HTMLTextAreaElement | null>(null);
  const placed = !!inline || (top != null && top > -9000);
  const asking = n.kind === "explanation" && n.question === "" && !n.pending && !locked;
  useEffect(() => {
    const box = editing ? editorRef.current : asking ? askRef.current : null;
    if (!box || !placed || document.activeElement === box) return;
    box.focus({ preventScroll: true });
    const l = box.value.length; if (editing) box.setSelectionRange(l, l);
    elRef.current?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [editing, asking, placed]);
  useEffect(() => {
    if (!elRef.current) return;
    const ro = new ResizeObserver(() => onResize());
    ro.observe(elRef.current);
    return () => ro.disconnect();
  }, [onResize]);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 3000); return () => clearTimeout(t); }, [armed]);

  const editable = !locked && (n.kind === "note" || n.kind === "definition" || n.kind === "clipping");
  // Saves as you type; leaving the box finishes. A note left empty is removed.
  const change = (text: string) => {
    setDraft(text);
    updateNode(n.id, { body: text, ...(n.kind === "note" ? { title: noteTitle(text) } : {}) });
  };
  const finish = () => {
    const body = draft.trim();
    if (!body && n.kind === "note") { removeNode(n.id); onDone(); return; }
    if (body !== (n.body || "")) updateNode(n.id, { body, ...(n.kind === "note" ? { title: noteTitle(body) } : {}) });
    onDone();
  };
  const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur(); }
  };
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft, editing]);
  // Clicking your words edits them right here. A source stays in this card so you can scroll the paper;
  // Open is what puts it in the trail. Buttons, links and inputs keep their own behaviour.
  const onClick = (e: MouseEvent) => {
    const t = e.target as HTMLElement;
    if (moved.current) { moved.current = false; return; } // that was a drag, not a click
    if (editing || t.closest("button, a, input, textarea, form, [role=radiogroup], .bcard-article")) return;
    if (quiet) { onPick?.(); return; }
    // A source stays on this canvas. Clicking it brings its own branches forward; Open is what starts a new page.
    if (n.kind === "source" && !inline) { onPick?.(); return; }
    if (editable && n.body && t.closest(".bcard-note, .bcard-body") && !window.getSelection()?.toString()) { onEdit(); return; }
    onOpen();
  };

  const corners: Corner[] = side === "left" ? ["sw", "se", "nw", "ne"] : ["se", "sw", "ne", "nw"];
  const first = n.anchors[0];
  const unattached = n.anchors.length === 0;
  const meta = doc ? [doc.site || doc.format.toUpperCase(), doc.pages > 1 ? plural(doc.pages, "page") : ""].filter(Boolean).join(" · ") : n.url ? n.url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 40) : "";

  return (
    <div
      ref={(el) => { elRef.current = el; setRef?.(el); }}
      data-branch={n.id}
      data-testid="branch-card"
      data-kind={n.kind}
      data-side={inline ? undefined : side}
      data-lineage={quiet ? "quiet" : undefined}
      className={`bcard bcard-${n.kind} kind-${kindClass(n)} side-${side}${size && !inline && !quiet ? " sized" : ""}${focused ? " focused" : ""}${hot ? " hot" : ""}${inline ? " inline" : ""}${unattached ? " unattached" : ""}${showArticle ? " reading" : ""}${column ? " reading-col" : ""}${!inline && !column && !size && !quiet ? " fit" : ""}${editable ? " editable" : ""}${liveNudge ? " moving" : ""}${liveSize ? " sizing" : ""}${quiet ? " quiet" : ""}${nest ? " nest" : ""}`}
      style={!inline ? { ...(top != null ? { top } : {}), ...(outset ? (side === "left" ? { right: outset } : { left: outset }) : {}), ...(quiet ? {} : column ? { height: column } : size ? { width: size.w, height: size.h } : pane ? { maxHeight: scrollWithin ?? pane, ...(scrollWithin ? { height: scrollWithin } : {}) } : {}),
        // While dragging, the card follows the pointer; once dropped, the layout places it (its `dy` is part of where it sits).
        ...(!column && (nudge?.away || liveNudge) ? { transform: `translate(${(side === "left" ? -1 : 1) * (nudge?.away || 0)}px, ${liveNudge ? liveNudge.dy - (n.nudge?.dy || 0) : 0}px)` } : {}) } : undefined}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      onClick={onClick}
    >
      {!inline && !locked && <button className={`thread-handle card-handle${unattached ? " show" : ""}`} aria-label="Drag onto a sentence to link this branch there too" onPointerDown={onThreadStart} />}
      <div className={`bcard-head mono-label${!inline && !locked && !column ? " movable" : ""}`} onPointerDown={startMove} title={!inline && !locked && !column ? "Drag to move this card" : undefined}>
        <span className="kdot" />
        <span>{n.summary ? "Summary" : n.kind === "explanation" ? (n.question !== undefined ? "Claude · Ask" : `Claude · ${n.depth || "educational"}`) : n.kind === "definition" && n.defSource?.site === "Wikipedia" ? "Wikipedia" : KIND_LABEL[n.kind]}</span>
        {first && <><span>·</span><span>p. {first.page}</span></>}
        <span className="flex1" />
        {showArticle && <BranchCollection nodes={paperKids} onOpen={(k) => showPaperBranch(k.id)} />}
        {n.anchors.length > 1 && <span className="count">{n.anchors.length} links</span>}
        {childCount > 0 && <span className="count">{plural(childCount, "branch", "branches")}</span>}
        {unattached && <span className="count">Not linked</span>}
        {track && (locked ? <span className={`track-chip t-${track}`}>{TRACK_LABEL[track]}</span>
          : <button className={`track-chip t-${track}`} data-testid="track-chip" title={`Switch to ${TRACK_LABEL[otherTrack(track)]}`} aria-label={`${TRACK_LABEL[track]}. Switch to ${TRACK_LABEL[otherTrack(track)]}`}
              onClick={() => updateNode(n.id, { track: otherTrack(track) })}>{TRACK_LABEL[track]}</button>)}
      </div>
      {quiet && <div className="quiet-title serif">{n.title}</div>}
      <div className="bcard-scroll">

      {n.kind === "source" && (
        <>
          <div className="bcard-title serif">{n.title}</div>
          {n.pending ? <p className="bcard-meta"><span className="thinking"><i /><i /><i /></span> Opening…</p>
            : n.error ? <p className="bcard-error">{n.error} <button className="link-btn" onClick={() => loadUrl(n.id)}><RotateCw size={11} /> Retry</button></p>
            : <p className="bcard-meta">{meta}{doc?.warning ? " · may be incomplete" : ""}</p>}
          {showArticle && doc && (
            <div className="bcard-article serif" ref={articleRef} data-testid="article" aria-label={`${n.title}, the article`} onMouseUp={readExcerpt} onKeyUp={readExcerpt}>
              {doc.articleHtml ? <WikiArticle html={doc.articleHtml} blocks={doc.blocks} marks={paperMarks} hotId={paperHot} onLink={(href, title) => useStore.getState().setUI({ reader: { url: href, title: title || n.title, treeId: n.treeId, parentId: n.id, anchor: null } })} /> : doc.blocks.map((b) => {
                const Tag = b.kind === "h" ? "h4" : "p";
                return <Tag key={b.id} data-block={b.id}>{segments(b, paperMarks, paperHot)}</Tag>;
              })}
            </div>
          )}
        </>
      )}

      {n.kind === "definition" && (
        <>
          <div className="bcard-title serif">{n.title}</div>
          {n.pending ? <p className="bcard-meta"><span className="thinking"><i /><i /><i /></span> Looking it up…</p> : null}
          {!n.pending && !n.body && !editing && !locked && (
            <div className="bcard-empty">
              <p>{n.defSource?.site === "Wikipedia" ? "No Wikipedia article was found." : "No dictionary entry was found."}</p>
              <div className="row"><button className="btn btn-secondary btn-sm" onClick={onEdit}>Write your own</button><button className="btn btn-ghost btn-sm" onClick={() => explainNode(n)}><Sparkles size={12} />Explain with Claude</button></div>
            </div>
          )}
        </>
      )}

      {n.kind === "clipping" && n.clip && (
        <>
          {n.clip.source.url || locked ? (n.clip.source.url ? <a className="source-link" href={n.clip.source.url} target="_blank" rel="noopener"><SourceChip source={n.clip.source} /></a> : null) : (
            <form className="add-source" onSubmit={(e) => { e.preventDefault(); const u = src.trim(); if (!u) return; const full = /^https?:\/\//.test(u) ? u : "https://" + u; updateNode(n.id, { clip: { ...n.clip!, source: { url: full, site: siteName(full) } } }); }}>
              <input value={src} onChange={(e) => setSrc(e.target.value)} placeholder="Add source URL" aria-label="Source URL" />
            </form>
          )}
          <blockquote className="clip-text serif">{n.clip.text}</blockquote>
        </>
      )}

      {editing ? (
        <div className="bcard-edit">
          <textarea ref={editorRef} value={draft} onChange={(e) => change(e.target.value)} onBlur={finish} onKeyDown={keys} rows={2} aria-label="Note"
            onFocus={(e) => { const l = e.currentTarget.value.length; e.currentTarget.setSelectionRange(l, l); }}
            placeholder={n.kind === "definition" ? "Write a definition…" : n.kind === "clipping" ? "Your note on this clipping…" : "Write a note…"} />
          <p className="bcard-edit-hint muted">Saved as you type · Esc when done</p>
        </div>
      ) : (
        <>
          {n.kind !== "source" && n.body ? <Markdown text={n.body} className={n.kind === "note" ? "bcard-note serif" : "bcard-body"} /> : null}
          {n.kind === "explanation" && n.question && <p className="bcard-question serif">{n.question}</p>}
          {n.kind === "explanation" && n.question === "" && !n.pending && !locked && (
            <form className="bcard-ask" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if (question.trim()) runAsk(n.id, question); }}>
              <textarea ref={askRef} value={question} onChange={(e) => setQuestion(e.target.value)} rows={2} aria-label="Ask Claude about this passage" placeholder="Ask Claude about this passage…"
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } if (e.key === "Escape") { e.preventDefault(); e.currentTarget.blur(); } }} />
              <div className="row"><button type="submit" className="btn btn-primary btn-sm" disabled={!question.trim()}><Sparkles size={12} />Ask Claude</button><button type="button" className="btn btn-ghost btn-sm" onClick={() => removeNode(n.id)}>Cancel</button></div>
            </form>
          )}
          {n.kind === "explanation" && n.pending && !n.body && <p className="bcard-meta"><span className="thinking"><i /><i /><i /></span> Claude is thinking…</p>}
          {n.kind === "explanation" && n.error && <p className="bcard-error">{n.error}</p>}
          {n.kind === "definition" && n.body && <p className="bcard-meta">{n.defSource?.site ? `From ${n.defSource.site}` : "Your definition"}</p>}
          {n.kind === "clipping" && !n.body && !locked && <button className="add-note" onClick={onEdit}>Add your note…</button>}
        </>
      )}

      {n.kind === "explanation" && n.question === undefined && !n.pending && !locked && (
        <div className="bcard-depth" onClick={(e) => e.stopPropagation()}>
          <Segmented size="sm" label="Depth" value={n.depth || "educational"} onChange={(d: Depth) => runExplain(n.id, d)} options={[{ value: "educational", label: "Educational" }, { value: "technical", label: "Technical" }, { value: "both", label: "Both" }]} />
        </div>
      )}

      {(n.anchors.length > 1 || (focused && !inline && n.anchors.length > 0)) && (
        <div className="linked-list" data-testid="link-list">
          {n.anchors.map((x, i) => (i > 0 || focused) && (
            <div key={i} className="linked-row">
              <button className="linked" onClick={() => onJump(x.blockId)}>{i === 0 ? "Linked to" : "Also linked to"} p. {x.page}: <span className="serif">“{x.quote.slice(0, 60)}{x.quote.length > 60 ? "…" : ""}”</span></button>
              {!locked && <button className="icon-btn unlink" aria-label={`Unlink from “${x.quote.slice(0, 40)}”`} title="Unlink from this passage (the branch stays)" onClick={(e) => { e.stopPropagation(); removeAnchor(n.id, i, top); }}><Unlink size={12} /></button>}
            </div>
          ))}
        </div>
      )}
      </div>

      {!editing && (
        <div className="bcard-actions">
          <button onClick={onOpen} title={n.kind === "source" ? "Open as the next card" : "Open to read and write"}><ArrowRight size={13} />Open</button>
          {showArticle && paperKids.length > 0 && (
            <button aria-pressed={paperLayout === "spread"} data-testid="paper-spread" title={paperLayout === "spread" ? "Sit each branch beside the passage it came from" : "Show every branch, spaced evenly, with the passage it is linked to"}
              onClick={(e) => { e.stopPropagation(); setPaperLayout((m) => (m === "spread" ? "follow" : "spread")); }}>
              {paperLayout === "spread" ? "Beside the page" : "Spread evenly"}
            </button>
          )}
          {editable && <button onClick={onEdit}><Pencil size={13} />Edit</button>}
          {n.kind === "definition" && n.defSource?.url && (
            <a href={n.defSource.url} target="_blank" rel="noopener" title={`Read ${n.defSource.site} in full`}
              onClick={(e) => { const url = n.defSource?.url; if (!onRead || !url || e.metaKey || e.ctrlKey) return; e.preventDefault(); e.stopPropagation(); onRead(url); }}>{n.defSource.site}</a>
          )}
          {n.kind === "definition" && n.body && !locked && <button onClick={() => explainNode(n)} title="Claude explains this term in the margin"><Sparkles size={13} />Explain</button>}
          <button onClick={onAsk} title="Ask Claude about this"><MessageCircle size={13} />Ask</button>
          {n.kind === "source" && (n.url || doc?.url) && <a href={n.url || doc?.url} target="_blank" rel="noopener" title="Open the original page"><ExternalLink size={13} />Original</a>}
          {!inline && !locked && <button onClick={() => updateNode(n.id, { side: side === "left" ? "right" : "left" })} title={`Move to the ${side === "left" ? "right" : "left"}`}><ArrowLeftRight size={13} />Move</button>}
          {!locked && <button className={armed ? "armed" : ""} onClick={() => (armed ? removeNode(n.id) : setArmed(true))} title="Delete">
            <Trash2 size={13} />{armed ? (childCount ? `Delete with ${plural(childCount, "branch", "branches")}?` : "Delete?") : ""}
          </button>}
        </div>
      )}
      {excerpt && <SelectionToolbar x={excerpt.x} y={Math.max(4, excerpt.y - 46)} onAction={actOnExcerpt} />}
      {showArticle && paperKids.length > 0 && !column && (
        <div hidden={paperLayout !== "spread"}>
          <PaperRail kids={paperKids} articleRef={articleRef} cardRef={elRef} mode={paperLayout} side={side} onHot={setPaperHot} />
        </div>
      )}
      {branchAt && <AddDialog mode="branch" anchor={branchAt} treeId={n.treeId} parentId={n.id} onClose={() => setBranchAt(null)} onCreated={() => setBranchAt(null)} />}
      {!inline && !locked && corners.map((corner) => (
        <span key={corner} className={`bcard-resize ${corner}`} data-corner={corner} role="presentation" title="Drag to resize" onPointerDown={startResize(corner)} onClick={(e) => e.stopPropagation()} />
      ))}
    </div>
  );
}
