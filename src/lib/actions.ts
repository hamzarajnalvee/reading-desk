// Branching actions shared by cards, dialogs and the command palette. They work on the store directly.
import type { Anchor, Depth, Doc, TreeNode } from "../data/types";
import { useStore } from "../store/useStore";
import { contentOf } from "./content";
import { ask, defineTerm, explain, fetchAsDoc } from "./api";
import { toast } from "./toast";
import { appendExcerpt } from "./writing";

const S = () => useStore.getState();
const running = new Map<string, AbortController>();

export const noteTitle = (body: string) => {
  const t = body.replace(/[#*_>`]/g, "").replace(/\s+/g, " ").trim();
  return t.length > 60 ? t.slice(0, 57).replace(/\s+\S*$/, "") + "…" : t || "Note";
};

/** Open a web address as a source branch. The card appears at once and fills in when the page arrives. */
export function branchFromUrl(treeId: string, parentId: string, anchor: Anchor | null, url: string, title?: string): string {
  const id = S().addBranch(treeId, {
    kind: "source", title: title || url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 80), parentId,
    anchors: anchor ? [anchor] : [], url, pending: true,
  });
  loadUrl(id);
  return id;
}

export async function loadUrl(nodeId: string) {
  const n = S().nodes[nodeId];
  if (!n?.url) return;
  S().updateNode(nodeId, { pending: true, error: undefined });
  try {
    let latest: Doc | null = null;
    const doc = await fetchAsDoc(n.url, undefined, (next) => {
      latest = next;
      useStore.setState((s) => ({ docs: { ...s.docs, [next.id]: next } }));
    });
    const ready = latest ?? doc;
    useStore.setState((s) => ({ docs: { ...s.docs, [ready.id]: ready } }));
    S().updateNode(nodeId, { docId: ready.id, title: ready.title, pending: false });
  } catch (e) {
    S().updateNode(nodeId, { pending: false, error: (e as Error).message || "Couldn't open that page." });
  }
}

/** A definition branch from a chosen article, or looked up when no chooser is open. */
export function branchDefinition(
  treeId: string,
  parentId: string,
  anchor: Anchor,
  pick?: { term: string; text: string; source: { site?: string; title?: string; url?: string } } | null,
): string {
  const term = (pick?.term || anchor.quote.replace(/^[^\w]+|[^\w]+$/g, "") || anchor.quote).slice(0, 80);
  if (pick) {
    return S().addBranch(treeId, {
      kind: "definition", title: term, parentId, anchors: [anchor], body: pick.text, defSource: pick.source,
    });
  }
  const id = S().addBranch(treeId, { kind: "definition", title: term, parentId, anchors: [anchor], body: "", pending: true });
  defineTerm(term).then((r) => {
    if (!S().nodes[id]) return;
    if (r) S().updateNode(id, { title: r.term, body: r.text, defSource: r.source, pending: false });
    else S().updateNode(id, { pending: false });
  });
  return id;
}

/** Empty definition card so the reader can write their own. */
export function branchOwnDefinition(treeId: string, parentId: string, anchor: Anchor, term?: string): string {
  const title = (term || anchor.quote.replace(/^[^\w]+|[^\w]+$/g, "") || anchor.quote).slice(0, 80);
  return S().addBranch(treeId, { kind: "definition", title, parentId, anchors: [anchor], body: "" });
}

/** The Wikipedia summary of a passage, as a card in the margin. The full article opens in the reader. */
export function branchWikipedia(treeId: string, parentId: string, anchor: Anchor): string {
  const term = anchor.quote.replace(/^[^\w]+|[^\w]+$/g, "").slice(0, 120) || anchor.quote;
  const id = S().addBranch(treeId, { kind: "definition", title: term, parentId, anchors: [anchor], body: "", pending: true, defSource: { site: "Wikipedia", url: wikipediaUrl(term) } });
  defineTerm(term, "wikipedia").then((r) => {
    if (!S().nodes[id]) return;
    if (r) S().updateNode(id, { title: r.term, body: r.text, defSource: r.source, pending: false });
    else S().updateNode(id, { pending: false });
  });
  return id;
}

/** A card in the margin where you ask Claude about a passage. Claude runs only when you send the question. */
export function branchAsk(treeId: string, parentId: string, anchor: Anchor): string {
  return S().addBranch(treeId, { kind: "explanation", title: anchor.quote.slice(0, 60), parentId, anchors: [anchor], body: "", question: "" });
}

export async function runAsk(nodeId: string, question: string) {
  const s = S();
  const n = s.nodes[nodeId];
  if (!n || !n.parentId || !question.trim()) return;
  const parent = s.nodes[n.parentId];
  const anchor = n.anchors[0];
  const content = contentOf(parent, s.docs);
  const block = content.blocks.find((b) => b.id === anchor?.blockId);
  running.get(nodeId)?.abort();
  const ctl = new AbortController();
  running.set(nodeId, ctl);
  s.updateNode(nodeId, { question: question.trim(), title: question.trim().slice(0, 80), pending: true, body: "", error: undefined });
  try {
    await ask({
      title: content.title, context: block?.text || "", signal: ctl.signal,
      messages: [{ role: "user", content: `About this passage: “${anchor?.quote || ""}”\n\n${question.trim()}` }],
      onText: (t) => S().updateNode(nodeId, { body: t }),
    });
    S().updateNode(nodeId, { pending: false });
  } catch (e) {
    if ((e as Error).name !== "AbortError") S().updateNode(nodeId, { pending: false, error: "Couldn't reach Claude. Is the app's server running?" });
  } finally { running.delete(nodeId); }
}

/** Ask Claude to explain a passage. Only ever called from an explicit button. */
export function branchExplanation(treeId: string, parentId: string, anchor: Anchor, depth: Depth = "educational"): string {
  const id = S().addBranch(treeId, { kind: "explanation", title: anchor.quote.slice(0, 60), parentId, anchors: [anchor], body: "", depth, pending: true });
  runExplain(id);
  return id;
}

export async function runExplain(nodeId: string, depth?: Depth) {
  const s = S();
  const n = s.nodes[nodeId];
  if (!n || !n.parentId) return;
  const parent = s.nodes[n.parentId];
  const anchor = n.anchors[0];
  const content = contentOf(parent, s.docs);
  const block = content.blocks.find((b) => b.id === anchor?.blockId);
  running.get(nodeId)?.abort();
  const ctl = new AbortController();
  running.set(nodeId, ctl);
  const d = depth || n.depth || "educational";
  s.updateNode(nodeId, { pending: true, depth: d, body: "", error: undefined });
  try {
    await explain({
      passage: anchor?.quote || n.title, context: block?.text || "", title: content.title, depth: d, signal: ctl.signal,
      onText: (t) => S().updateNode(nodeId, { body: t }),
    });
    S().updateNode(nodeId, { pending: false });
  } catch (e) {
    if ((e as Error).name !== "AbortError") S().updateNode(nodeId, { pending: false, error: "Couldn't reach Claude. Is the app's server running?" });
  } finally { running.delete(nodeId); }
}

/** Explain a definition (or any branch) more deeply: a Claude explanation growing from the same passage. */
export function explainNode(n: TreeNode) {
  if (!n.parentId || !n.anchors[0]) return;
  const id = branchExplanation(n.treeId, n.parentId, n.anchors[0], "both");
  toast("Claude is explaining in the margin");
  return id;
}

/** The English Wikipedia article for a term, opened in the reader. */
export const wikipediaUrl = (term: string) => `https://en.wikipedia.org/wiki/${encodeURIComponent(term.trim().replace(/\s+/g, "_"))}`;

/** Look a term up (Wiktionary, then Wikipedia) and add it to a card without a passage, e.g. straight onto the seed. */
export function addDefinition(treeId: string, parentId: string, term: string, marginY: number, source?: "wikipedia"): string {
  const t = term.trim().slice(0, 120);
  const id = S().addBranch(treeId, { kind: "definition", title: t, parentId, anchors: [], body: "", pending: true, marginY, ...(source ? { defSource: { site: "Wikipedia", url: wikipediaUrl(t) } } : {}) });
  defineTerm(t, source).then((r) => {
    if (!S().nodes[id]) return;
    if (r) S().updateNode(id, { title: r.term, body: r.text, defSource: r.source, pending: false });
    else S().updateNode(id, { pending: false });
  });
  return id;
}

/**
 * Quote a passage into the essay: the end of the tree's root, when the root is your own writing.
 * (A tree grown from a PDF or web page has no root to write in, so the quote goes to the Writing panel.)
 * The words stay highlighted where they came from, and a branch you quote is filed under Essay.
 */
export function quoteToEssay(treeId: string, a: Anchor, from: { title: string; site?: string }): "root" | "writing" {
  const s = S();
  const tree = s.trees.find((t) => t.id === treeId);
  if (!tree) return "writing";
  const root = s.nodes[tree.seedId];
  s.addHighlight(a.docId, a);
  const src = s.nodes[a.docId];
  if (src?.parentId && src.track !== "essay" && (src.kind === "definition" || src.kind === "explanation" || src.track === "rabbit")) s.updateNode(src.id, { track: "essay" });
  if (root?.kind === "note" && a.docId !== root.id) {
    s.updateNode(root.id, { body: appendExcerpt(root.body || "", a, from).replace(/\s+$/, "") });
    return "root";
  }
  s.updateTree(treeId, { understanding: appendExcerpt(tree.understanding || "", a, from) });
  return "writing";
}
