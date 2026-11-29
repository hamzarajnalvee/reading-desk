// Turning fetched web pages into clean, readable HTML with Mozilla Readability (the engine behind Firefox Reader View).
import { JSDOM } from "jsdom";
import { Readability } from "@mozilla/readability";
import { mergeExtractWarning } from "../src/lib/textQuality.js";

export interface Extracted { title: string; byline?: string; site?: string; html: string; textLength: number; warning?: string; articleHtml?: string }

const WIKI_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "a", "img", "figure", "figcaption", "table", "thead", "tbody", "tfoot", "tr", "th", "td", "ul", "ol", "li", "sup", "sub", "span", "div", "b", "i", "em", "strong", "blockquote", "caption", "section", "dl", "dt", "dd", "br", "hr", "cite", "abbr", "small", "q", "code", "pre", "picture", "source"]);
const WIKI_ATTR = new Set(["href", "src", "srcset", "alt", "title", "width", "height", "colspan", "rowspan", "class", "id"]);
const WIKI_CLASS = /^(infobox(_v2)?|thumb(inner)?|tright|tleft|float(right|left)|mw-headline|hatnote|gallery|wikitable|center|nowrap|metadata|vcard)$/;

function absUrl(value: string, base: string): string {
  return value.split(",").map((part) => {
    const bits = part.trim().split(/\s+/);
    if (!bits[0]) return "";
    try {
      const u = new URL(bits[0], base);
      if (u.protocol !== "http:" && u.protocol !== "https:") return "";
      bits[0] = u.href;
      return bits.join(" ");
    } catch { return ""; }
  }).filter(Boolean).join(", ");
}

/** The article body of a Wikipedia page, with images kept and scripts, edit links and navigation removed. */
export function wikipediaArticle(doc: Document, pageUrl: string): string | null {
  let host = "";
  try { host = new URL(pageUrl).hostname; } catch { return null; }
  if (!/(^|\.)wikipedia\.org$/i.test(host)) return null;
  const root = doc.querySelector("#mw-content-text .mw-parser-output");
  if (!root) return null;
  const clone = root.cloneNode(true) as HTMLElement;
  clone.querySelectorAll("script, style, link, noscript, iframe, object, embed, form, input, button, .mw-editsection, .navbox, .vertical-navbox, .noprint, .mw-empty-elt, .sistersitebox, .ambox").forEach((e) => e.remove());
  clone.querySelectorAll("img").forEach((img) => {
    const src = img.getAttribute("src") || img.getAttribute("data-src") || "";
    if (src) img.setAttribute("src", src);
  });
  const clean = (el: Element) => {
    const tag = el.tagName.toLowerCase();
    if (el !== clone && !WIKI_TAGS.has(tag)) { el.replaceWith(...el.childNodes); return; }
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase();
      if (!WIKI_ATTR.has(n)) { el.removeAttribute(a.name); continue; }
      if (n === "href" || n === "src" || n === "srcset") {
        const abs = absUrl(a.value, pageUrl);
        if (!abs) el.removeAttribute(a.name);
        else el.setAttribute(n, abs);
      } else if (n === "class") {
        const kept = a.value.split(/\s+/).filter((c) => WIKI_CLASS.test(c));
        if (kept.length) el.setAttribute("class", kept.join(" "));
        else el.removeAttribute("class");
      } else if (n === "id" && !/^[A-Za-z][\w:.-]{0,80}$/.test(a.value)) el.removeAttribute(a.name);
    }
  };
  for (const el of [...clone.querySelectorAll("*")].reverse()) clean(el);
  clean(clone);
  let html = clone.innerHTML.trim();
  if (html.length > 1_200_000) {
    clone.querySelectorAll(".reflist, .refbegin, ol.references").forEach((e) => e.remove());
    html = clone.innerHTML.trim();
  }
  if (html.length > 1_200_000) html = html.slice(0, 1_200_000).replace(/<[^>]*$/, "");
  return html || null;
}

export function extractArticle(html: string, url: string): Extracted {
  const dom = new JSDOM(html, { url });
  const doc = dom.window.document;
  const site = doc.querySelector('meta[property="og:site_name"]')?.getAttribute("content") || new URL(url).hostname.replace(/^www\./, "");
  const articleHtml = wikipediaArticle(doc, url) || undefined;
  const article = new Readability(doc, { keepClasses: false }).parse();
  if (!article || !article.content) {
    const raw = doc.body?.textContent?.trim().slice(0, 20000) || "";
    return {
      title: doc.title || url,
      site,
      html: articleHtml || `<p>${raw}</p>`,
      articleHtml,
      textLength: 0,
      warning: mergeExtractWarning(raw, "This page couldn't be simplified, so its raw text is shown. Open the original to check it."),
    };
  }
  const text = article.textContent?.trim() || "";
  const textLength = text.length;
  const short = textLength < 600 ? "Only a little text was found on this page. Open the original to check nothing is missing." : undefined;
  return {
    title: article.title || doc.title || url,
    byline: article.byline || undefined,
    site: article.siteName || site,
    html: article.content,
    articleHtml,
    textLength,
    warning: mergeExtractWarning(text, short),
  };
}
