// Popup of Wikipedia / Wiktionary hits for a selected phrase. The reader picks the right article.
import { useEffect, useRef, useState } from "react";
import { BookOpen, ExternalLink, Loader2, Search, X } from "lucide-react";
import type { Anchor } from "../../data/types";
import { defineTerm, searchArticles, type ArticleHit } from "../../lib/api";
import { branchDefinition, branchFromUrl, branchOwnDefinition } from "../../lib/actions";

type Props = {
  query: string;
  treeId: string;
  parentId: string;
  anchor: Anchor;
  onClose: () => void;
  onPicked: (nodeId: string, openAsCard?: boolean) => void;
};

export function ArticleChooser({ query, treeId, parentId, anchor, onClose, onPicked }: Props) {
  const [q, setQ] = useState(query);
  const [busy, setBusy] = useState(true);
  const [picking, setPicking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<ArticleHit[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const runSearch = async (term: string) => {
    const t = term.trim();
    if (!t) { setResults([]); setBusy(false); return; }
    setBusy(true); setError(null);
    try {
      setResults(await searchArticles(t));
    } catch (e) {
      setError((e as Error).message || "Couldn't search.");
      setResults([]);
    } finally { setBusy(false); }
  };

  useEffect(() => { void runSearch(query); const t = setTimeout(() => inputRef.current?.focus(), 40); return () => clearTimeout(t); }, [query]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const useHit = async (hit: ArticleHit) => {
    setPicking(hit.url);
    try {
      if (hit.kind === "definition" || hit.site === "Wiktionary") {
        const def = await defineTerm(hit.title);
        const id = branchDefinition(treeId, parentId, anchor, def || {
          term: hit.title,
          text: hit.snippet,
          source: { site: hit.site, title: hit.title, url: hit.url },
        });
        onPicked(id);
        return;
      }
      const def = await defineTerm(hit.title);
      if (def) {
        onPicked(branchDefinition(treeId, parentId, anchor, def));
        return;
      }
      // No summary: open the article as a source branch instead.
      onPicked(branchFromUrl(treeId, parentId, anchor, hit.url, hit.title), true);
    } finally { setPicking(null); }
  };

  const openAsSource = (hit: ArticleHit) => {
    onPicked(branchFromUrl(treeId, parentId, anchor, hit.url, hit.title), true);
  };

  const writeOwn = () => {
    const id = branchOwnDefinition(treeId, parentId, anchor, q.trim() || query);
    onPicked(id);
  };

  return (
    <div className="dialog-shade" onMouseDown={onClose}>
      <div className="dialog article-chooser" role="dialog" aria-modal="true" aria-label="Choose an article" data-testid="article-chooser" onMouseDown={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <div>
            <h2 className="serif">Choose an article</h2>
            <p className="dialog-quote serif">“{anchor.quote.slice(0, 160)}{anchor.quote.length > 160 ? "…" : ""}”</p>
          </div>
          <button className="icon-btn" aria-label="Close" onClick={onClose}><X size={16} /></button>
        </div>
        <form className="dialog-body" onSubmit={(e) => { e.preventDefault(); void runSearch(q); }}>
          <label className="chooser-search">
            <Search size={15} aria-hidden />
            <input ref={inputRef} className="field" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" placeholder="Search Wikipedia…" />
          </label>
          {busy && <p className="muted small chooser-status"><Loader2 size={14} className="spin" aria-hidden /> Searching…</p>}
          {!busy && error && <p className="dialog-error">{error}</p>}
          {!busy && !error && results.length === 0 && (
            <div className="chooser-empty">
              <p>No matching articles. Try another search, or write your own definition.</p>
            </div>
          )}
          {!busy && results.length > 0 && (
            <ul className="chooser-list" role="listbox" aria-label="Search results">
              {results.map((hit) => (
                <li key={`${hit.site}:${hit.url}`}>
                  <button type="button" className="chooser-hit" role="option" disabled={!!picking} onClick={() => void useHit(hit)} aria-label={`Use ${hit.title} from ${hit.site}`}>
                    <span className="chooser-hit-top">
                      <BookOpen size={14} aria-hidden />
                      <span className="chooser-hit-title serif">{hit.title}</span>
                      <span className="mono-label">{hit.site}</span>
                    </span>
                    <span className="chooser-hit-snip muted">{hit.snippet}</span>
                  </button>
                  {hit.kind === "article" && (
                    <button type="button" className="chooser-open link-btn" disabled={!!picking} onClick={() => openAsSource(hit)}>
                      <ExternalLink size={12} /> Open as source
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="dialog-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button type="button" className="btn btn-secondary" onClick={writeOwn}>Write your own</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !q.trim()}>Search</button>
          </div>
        </form>
      </div>
    </div>
  );
}
