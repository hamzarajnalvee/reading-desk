// Browser-side calls to the local API server (server/index.ts). The API key never reaches the browser.
import type { Doc, Source } from "../data/types";
import { docFromHtml, ingestFile, IngestError } from "./ingest";
import { authHeader } from "./supabase";

async function streamInto(res: Response, onText: (full: string) => void): Promise<string> {
  if (!res.ok) {
    const j = (res.headers.get("content-type") || "").includes("json") ? await res.json().catch(() => null) : null;
    throw new Error(j?.error || `Request failed (${res.status})`);
  }
  if (!res.body) { const t = await res.text(); onText(t); return t; }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let full = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    full += dec.decode(value, { stream: true });
    onText(full);
  }
  return full;
}
/** Claude calls carry the Supabase session token when signed in, so a hosted server can check who is asking. */
const post = async (path: string, body: unknown, signal?: AbortSignal) =>
  fetch(path, { method: "POST", headers: { "Content-Type": "application/json", ...(await authHeader()) }, body: JSON.stringify(body), signal });

export async function ask(o: { title: string; context: string; messages: { role: "user" | "assistant"; content: string }[]; signal?: AbortSignal; onText: (t: string) => void }) {
  return streamInto(await post("/api/ask", { title: o.title, context: o.context, messages: o.messages }, o.signal), o.onText);
}
export async function explain(o: { passage: string; context: string; title: string; depth: string; signal?: AbortSignal; onText: (t: string) => void }) {
  return streamInto(await post("/api/explain", o, o.signal), o.onText);
}
export async function summarise(o: { title: string; material: string; signal?: AbortSignal; onText: (t: string) => void }) {
  return streamInto(await post("/api/summarise", o, o.signal), o.onText);
}

/** Ask Claude to suggest a track for each branch. Only called from the Sort with Claude button. */
export async function suggestTracks(statement: string, items: { id: string; kind: string; title: string; text?: string }[]): Promise<Record<string, "essay" | "rabbit">> {
  const r = await post("/api/sort", { statement, items });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.error || `Request failed (${r.status})`);
  return j?.tracks || {};
}

export type SearchHit = { title: string; url: string; snippet?: string; meta?: string; free?: boolean };
/** Search Wikipedia or research papers (OpenAlex) through the app's server. */
export async function search(q: string, source: "wikipedia" | "papers"): Promise<SearchHit[]> {
  let r: Response;
  try { r = await fetch(`/api/search?source=${source}&q=${encodeURIComponent(q)}`); }
  catch { throw new Error("Couldn't reach the app's server. Is npm run dev running?"); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.error || `Search failed (${r.status})`);
  return j?.hits || [];
}

export type ArticleHit = {
  title: string;
  snippet: string;
  url: string;
  site: "Wikipedia" | "Wiktionary";
  kind: "article" | "definition";
};

/** Wikipedia / Wiktionary candidates so the reader can pick the right article. */
export async function searchArticles(query: string): Promise<ArticleHit[]> {
  try {
    const r = await fetch(`/api/articles?q=${encodeURIComponent(query)}`);
    if (!r.ok) return [];
    const j = (await r.json()) as { results?: ArticleHit[] };
    return j.results || [];
  } catch { return []; }
}

/** Dictionary definition (Wiktionary / Wikipedia). Null when nothing was found. */
export async function defineTerm(term: string, source?: "wikipedia"): Promise<{ term: string; text: string; source: Source } | null> {
  try {
    const r = await fetch(`/api/define?term=${encodeURIComponent(term)}${source ? `&source=${source}` : ""}`);
    return r.ok ? r.json() : null;
  } catch { return null; }
}

/** Open a web address as a Doc: web pages via Readability, PDFs/EPUBs/text via the normal file readers. */
export async function fetchAsDoc(url: string, onProgress?: (m: string) => void, onGrow?: (doc: Doc) => void): Promise<Doc> {
  onProgress?.("Downloading…");
  let r: Response;
  try { r = await fetch(`/api/fetch?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(120000) }); }
  catch (e) { throw new IngestError((e as Error).name === "TimeoutError" || (e as Error).name === "AbortError" ? "That took too long to download. Save it and add the file instead." : "Couldn't reach the app's server. Is npm run dev running?"); }
  const type = r.headers.get("content-type") || "";
  if (!r.ok) {
    const j = type.includes("json") ? await r.json().catch(() => null) : null;
    throw new IngestError(j?.error || `Couldn't open that address (${r.status}).`);
  }
  if (type.includes("application/json")) {
    const j = await r.json();
    return docFromHtml(j.html, { title: j.title, url: j.url, site: j.site, byline: j.byline, warning: j.warning, articleHtml: j.articleHtml });
  }
  const name = decodeURIComponent(r.headers.get("X-File-Name") || "download");
  const finalUrl = decodeURIComponent(r.headers.get("X-Final-Url") || url);
  const site = new URL(finalUrl).hostname.replace(/^www\./, "");
  const len = Number(r.headers.get("content-length") || 0);
  const reader = r.body?.getReader();
  if (!reader) throw new IngestError("The file came back empty.");
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.byteLength;
    onProgress?.(len ? `Downloading… ${Math.min(100, Math.round((got / len) * 100))}%` : `Downloading… ${(got / (1024 * 1024)).toFixed(1)} MB`);
  }
  const blob = new Blob(chunks.map((c) => c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength) as ArrayBuffer), { type });
  const ext = /\.(pdf|epub|docx|txt|md)$/i.test(name) ? "" : type.includes("pdf") ? ".pdf" : type.includes("epub") ? ".epub" : ".txt";
  const stamp = (d: Doc): Doc => ({ ...d, url: finalUrl, site });
  const doc = await ingestFile(new File([blob], name + ext, { type: blob.type }), (m) => onProgress?.(m), onGrow && ((next) => onGrow(stamp(next))));
  return stamp(doc);
}
