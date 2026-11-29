// A first-run walkthrough. Home tips stay on the library. From the page onward, each tip opens the part it describes and shows it with a real example.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useStore } from "../store/useStore";

type Scene = "home" | "page" | "selection" | "branches" | "map" | "writing";
interface Step { scene: Scene; target?: string; title: string; body: string }

const STEPS: Step[] = [
  { scene: "home", title: "A tree grows from one thing you read", body: "Start with an idea, a page, or a file. Every sentence you follow becomes a branch, and you can always come back to where you began." },
  { scene: "home", target: "new-tree", title: "Start a tree", body: "New tree takes an idea you write, a web address, a file, or text you paste." },
  { scene: "page", title: "This is the page", body: "Scroll inside the page. The canvas around it is open space for the branches you add." },
  { scene: "selection", title: "Select a sentence", body: "Highlight any words. The toolbar offers a note, a definition, a quote in your writing, or another source. Explain and Ask are the only ones that call Claude." },
  { scene: "branches", title: "Drag it onto the canvas", body: "Drag a selection up, down, or to either side. The canvas follows your pointer, and the note stays where you let go." },
  { scene: "map", title: "Map shows the whole tree", body: "Read stays on the page. Map draws every branch. Notebook gathers what you wrote." },
  { scene: "writing", title: "Quotes land in Writing", body: "Select a passage and press Quote. It arrives in quotation marks, with a link back to the page it came from." },
];

const SAMPLE_PHRASES = ["replaced with a token", "card networks such as Visa", "an end or purpose"];

function place(rect: DOMRect | null): { hole: CSSProperties | null; card: CSSProperties } {
  const w = 320;
  if (!rect || rect.width < 8 || rect.height < 8) return { hole: null, card: { bottom: 68, top: "auto", left: Math.max(16, (window.innerWidth - 320) / 2) } };
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - 8));
  const top = Math.max(8, Math.min(rect.top, window.innerHeight - 8));
  const right = Math.max(left + 8, Math.min(rect.right, window.innerWidth - 8));
  const bottom = Math.max(top + 8, Math.min(rect.bottom, window.innerHeight - 8));
  const hole = { left: left - 6, top: top - 6, width: right - left + 12, height: bottom - top + 12 };
  const tall = rect.height > window.innerHeight * 0.62;
  if (tall) return { hole, card: { left: 24, bottom: 68, top: "auto" } };
  let x = Math.max(16, Math.min(rect.left, window.innerWidth - w - 16));
  let y = rect.bottom + 16;
  if (y > window.innerHeight - 200) y = Math.max(16, rect.top - 200);
  return { hole, card: { left: x, top: y } };
}

function here(): string {
  return `${window.location.pathname}${window.location.search}`;
}

/** Open `id` on the seed, or keep the trail already open on that tree. */
function treeUrl(id: string, view: "cards" | "map"): string {
  const params = new URLSearchParams(window.location.search);
  const same = window.location.pathname === `/tree/${id}`;
  const path = same ? params.get("path") || "" : "";
  const next = new URLSearchParams();
  if (path) next.set("path", path);
  if (view === "map") next.set("view", "map");
  const search = next.toString();
  return `/tree/${id}${search ? `?${search}` : ""}`;
}

function clearSelection() {
  window.getSelection()?.removeAllRanges();
  const wrap = document.querySelector('[data-coach="card"] .sheet-wrap');
  if (wrap && !wrap.classList.contains("writable")) wrap.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
}

function applyRange(range: Range, root: Element) {
  range.startContainer.parentElement?.closest("[data-block]")?.scrollIntoView({ block: "center", inline: "nearest" });
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  root.closest(".sheet-wrap")?.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
}

/** A range covering character offsets of a block's text, even when a mark splits it across nodes. */
function rangeInBlock(block: Element, start: number, end: number): Range | null {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let seen = 0;
  let startNode: Text | null = null;
  let startOff = 0;
  let endNode: Text | null = null;
  let endOff = 0;
  let node: Text | null;
  while ((node = walker.nextNode() as Text | null)) {
    const next = seen + node.data.length;
    if (!startNode && start < next) { startNode = node; startOff = start - seen; }
    if (startNode && end <= next) { endNode = node; endOff = end - seen; break; }
    seen = next;
  }
  if (!startNode || !endNode) return null;
  const range = document.createRange();
  range.setStart(startNode, startOff);
  range.setEnd(endNode, endOff);
  return range;
}

function selectIn(root: Element, phrase: string): boolean {
  for (const block of root.querySelectorAll("[data-block]")) {
    const at = (block.textContent || "").indexOf(phrase);
    if (at < 0) continue;
    const range = rangeInBlock(block, at, at + phrase.length);
    if (!range) continue;
    applyRange(range, root);
    return true;
  }
  return false;
}

/** Select a short example on the open page. Returns the words, or null if the page is not ready. */
function selectExample(): string | null {
  const root = document.querySelector('[data-coach="card"] .sheet');
  if (!root) return null;
  for (const phrase of SAMPLE_PHRASES) if (selectIn(root, phrase)) return phrase;
  for (const block of root.querySelectorAll("[data-block]:not(.blk-h)")) {
    const text = (block.textContent || "").trim();
    const words = text.split(/\s+/).slice(0, 6).join(" ");
    if (words.length < 8) continue;
    const range = rangeInBlock(block, 0, words.length);
    if (!range) continue;
    applyRange(range, root);
    return words;
  }
  return null;
}

function scrollQuote(quote: string) {
  const root = document.querySelector('[data-coach="card"] .sheet');
  if (!root || !quote) return;
  const needle = quote.slice(0, 24);
  for (const block of root.querySelectorAll("[data-block]")) {
    if (!(block.textContent || "").includes(needle)) continue;
    block.scrollIntoView({ block: "center", inline: "nearest" });
    return;
  }
}

function targetEl(step: Step, hasTree: boolean): Element | null {
  if (!hasTree && step.scene !== "home") return document.querySelector('[data-coach="new-tree"]');
  if (step.scene === "home") return step.target ? document.querySelector(`[data-coach="${step.target}"]`) : null;
  if (step.scene === "page") return document.querySelector('[data-coach="card"]');
  if (step.scene === "selection") return document.querySelector('[data-testid="selection-toolbar"]') || document.querySelector('[data-coach="card"]');
  if (step.scene === "branches") return document.querySelector('[data-coach="card"] [data-branch]') || document.querySelector('[data-coach="margin"]');
  if (step.scene === "map") return document.querySelector('[data-testid="tree-map"]');
  return document.querySelector('[data-testid="understanding"]');
}

function tipBody(step: Step, note: string | null, stranded: boolean): string {
  if (stranded) return `Start a tree to see this. ${step.body}`;
  if (step.scene === "page" && note) return `This is “${note}”. Scroll inside the page. The canvas around it is open space for the branches you add.`;
  if (step.scene === "selection" && note) return `“${note}” is selected on this page. The toolbar offers a note, a definition, a quote in your writing, or another source. Explain and Ask are the only ones that call Claude.`;
  if (step.scene === "branches" && note) return `“${note}” sits beside the sentence it came from. Drag a selection up, down, or to either side. The canvas follows your pointer, and the note stays where you let go.`;
  if (step.scene === "map" && note) return `This is the map of “${note}”. Read stays on the page. Map draws every branch. Notebook gathers what you wrote.`;
  if (step.scene === "writing" && note) return `This is Writing for “${note}”. Select a passage and press Quote. It arrives in quotation marks, with a link back to the page it came from.`;
  return step.body;
}

export function CoachMarks() {
  const stepIndex = useStore((s) => s.ui.coachStep);
  const setUI = useStore((s) => s.setUI);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const step = STEPS[stepIndex];
  const [box, setBox] = useState<{ hole: CSSProperties | null; card: CSSProperties }>(() => place(null));
  const [note, setNote] = useState<string | null>(null);
  const [hasTree, setHasTree] = useState(true);
  const pathRef = useRef(pathname);
  const tourTree = useRef<string | null>(null);
  const startUrl = useRef<string | null>(null);
  const branchesBefore = useRef<boolean | null>(null);
  const applied = useRef<number | null>(null);

  const chooseTree = (): string | null => {
    if (tourTree.current && useStore.getState().trees.some((t) => t.id === tourTree.current)) return tourTree.current;
    const open = window.location.pathname.match(/^\/tree\/([^/]+)/);
    const trees = useStore.getState().trees;
    const id = (open && trees.some((t) => t.id === open[1]) ? open[1] : null) || trees.find((t) => t.id === "tr-payments")?.id || trees[0]?.id || null;
    tourTree.current = id;
    return id;
  };

  const finish = (back: boolean) => {
    clearSelection();
    const patch: { coachStep: number; drawer: null; branchesOpen?: boolean } = { coachStep: STEPS.length, drawer: null };
    if (branchesBefore.current != null) patch.branchesOpen = branchesBefore.current;
    branchesBefore.current = null;
    tourTree.current = null;
    const home = startUrl.current;
    startUrl.current = null;
    setUI(patch);
    if (back && home && home !== here()) navigate(home);
  };

  // Moving from home onto a tree continues into the page tips. Opening the desk already on a tree stays on the current tip.
  useEffect(() => {
    const previous = pathRef.current;
    pathRef.current = pathname;
    if (previous.startsWith("/tree/") || !pathname.startsWith("/tree/") || !step || step.scene !== "home") return;
    const next = STEPS.findIndex((s) => s.scene === "page");
    if (next > stepIndex) setUI({ coachStep: next });
  }, [pathname, step, stepIndex, setUI]);

  // Remember where the tour began, so Skip can put the desk back, and which tree to demonstrate.
  useEffect(() => {
    if (stepIndex >= STEPS.length) return;
    if (startUrl.current != null) return;
    startUrl.current = here();
    const open = window.location.pathname.match(/^\/tree\/([^/]+)/);
    if (open && useStore.getState().trees.some((t) => t.id === open[1])) tourTree.current = open[1];
  }, [stepIndex]);

  // Open the surface this tip is about, and put a real example on it.
  // The step showing when the desk opens does not move the page, so a tree can load with the tour waiting.
  useEffect(() => {
    const current = STEPS[stepIndex];
    if (!current || stepIndex >= STEPS.length) return;
    if (applied.current === stepIndex) return;
    const previous = applied.current;
    applied.current = stepIndex;
    if (previous === null) return;
    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (fn: () => void, ms: number) => { timers.push(setTimeout(() => { if (!cancelled) fn(); }, ms)); };

    if (current.scene === "home") {
      clearSelection();
      setUI({ drawer: null, focus: false });
      setNote(null);
      setHasTree(true);
      if (window.location.pathname !== "/") navigate("/");
    } else {
      const id = chooseTree();
      setHasTree(!!id);
      if (!id) setNote(null);
      else {
        const state = useStore.getState();
        const tree = state.trees.find((t) => t.id === id)!;
        const seedTitle = state.nodes[tree.seedId]?.title || tree.title;
        if (current.scene === "page") {
          const url = treeUrl(id, "cards");
          if (url !== here()) navigate(url);
          setUI({ drawer: null, focus: false, reader: null, popup: null });
          clearSelection();
          setNote(seedTitle);
        } else if (current.scene === "selection") {
          const url = treeUrl(id, "cards");
          if (url !== here()) navigate(url);
          setUI({ drawer: null, focus: false, reader: null, popup: null });
          const look = () => {
            const phrase = selectExample();
            if (phrase) setNote(phrase);
            return !!phrase;
          };
          if (!look()) later(() => { if (!look()) later(() => { if (!look()) setNote(null); }, 400); }, 250);
        } else if (current.scene === "branches") {
          const url = treeUrl(id, "cards");
          if (url !== here()) navigate(url);
          if (branchesBefore.current == null) branchesBefore.current = !!state.ui.branchesOpen;
          setUI({ drawer: null, focus: false, reader: null, popup: null, branchesOpen: true });
          clearSelection();
          const children = Object.values(state.nodes).filter((n) => n.parentId === tree.seedId);
          const example = children.find((n) => n.kind !== "source" && n.anchors[0]) || children.find((n) => n.anchors[0]) || children[0];
          setNote(example?.title || null);
          const show = () => { if (example?.anchors[0]) scrollQuote(example.anchors[0].quote); };
          later(show, 280);
          later(show, 700);
        } else if (current.scene === "map") {
          const url = treeUrl(id, "map");
          if (url !== here()) navigate(url);
          setUI({ drawer: null, focus: false });
          clearSelection();
          setNote(tree.title);
        } else {
          const url = treeUrl(id, "cards");
          if (url !== here()) navigate(url);
          setUI({ drawer: "understanding", focus: false });
          clearSelection();
          setNote(tree.title);
        }
      }
    }
    return () => { cancelled = true; timers.forEach(clearTimeout); };
  }, [stepIndex, navigate, setUI]);

  useEffect(() => {
    if (!step || stepIndex >= STEPS.length) return;
    const measure = () => setBox(place(targetEl(step, hasTree)?.getBoundingClientRect() ?? null));
    measure();
    const timers = [320, 800].map((ms) => setTimeout(measure, ms));
    window.addEventListener("resize", measure);
    return () => { timers.forEach(clearTimeout); window.removeEventListener("resize", measure); };
  }, [step, stepIndex, pathname, note, hasTree]);

  if (!step || stepIndex >= STEPS.length) return null;
  const stranded = step.scene !== "home" && !hasTree;
  const last = stepIndex === STEPS.length - 1;
  return (
    <>
      {box.hole && <div className="coach-hole" style={box.hole} />}
      <div className="coach" style={box.card} role="dialog" aria-label="Tip">
        <div className="mono-label">Tip {stepIndex + 1} of {STEPS.length}</div>
        <h4 className="serif">{step.title}</h4>
        <p>{tipBody(step, note, stranded)}</p>
        <div className="coach-actions">
          <button className="link-btn" onClick={() => finish(true)}>Skip</button>
          <div className="coach-nav">
            <button className="icon-btn" aria-label="Previous tip" disabled={stepIndex === 0} onClick={() => setUI({ coachStep: stepIndex - 1 })}><ArrowLeft size={16} /></button>
            <button className="icon-btn coach-next" aria-label={last ? "Done" : "Next tip"} onClick={() => (last ? finish(false) : setUI({ coachStep: stepIndex + 1 }))}><ArrowRight size={16} /></button>
          </div>
        </div>
      </div>
    </>
  );
}
