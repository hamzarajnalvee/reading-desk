// Wikipedia pages are shown as their own article (images included). This only checks the host and
// strips anything a page should never run. The server does the real cleanup before the HTML is stored.

/** Leaf elements a Wikipedia article's paragraphs are taken from. Keep this in step with `htmlParas` in ingest.ts. */
export const WIKI_LEAF = "h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,figcaption,td,div";

export function isWikipedia(url?: string): boolean {
  if (!url) return false;
  try { return /(^|\.)wikipedia\.org$/i.test(new URL(url).hostname); } catch { return false; }
}

/** Drop scripts and event handlers before the article HTML is rendered. */
export function sanitizeWiki(html: string): string {
  const d = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const root = d.body.firstElementChild;
  if (!root) return "";
  root.querySelectorAll("script,style,iframe,object,embed,link,meta,form").forEach((e) => e.remove());
  root.querySelectorAll("*").forEach((el) => {
    for (const a of [...el.attributes]) {
      if (/^on/i.test(a.name) || a.name === "srcdoc") el.removeAttribute(a.name);
      if ((a.name === "href" || a.name === "src") && /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name);
    }
  });
  return root.innerHTML;
}

/** Paragraphs and headings a quote can be anchored to, in the same order `htmlParas` walks them. */
export function wikiLeaves(root: ParentNode): HTMLElement[] {
  const out: HTMLElement[] = [];
  root.querySelectorAll(WIKI_LEAF).forEach((e) => {
    if (e.querySelector(WIKI_LEAF)) return;
    if (!(e.textContent || "").replace(/\s+/g, " ").trim()) return;
    out.push(e as HTMLElement);
  });
  return out;
}
