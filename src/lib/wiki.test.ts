import { describe, expect, it } from "vitest";
import { docFromHtml } from "./ingest";
import { isWikipedia, sanitizeWiki } from "./wiki";

describe("wikipedia pages", () => {
  it("recognises a wikipedia host", () => {
    expect(isWikipedia("https://en.wikipedia.org/wiki/Bishop")).toBe(true);
    expect(isWikipedia("https://example.com/wiki/Bishop")).toBe(false);
  });
  it("strips scripts before the article is shown", () => {
    const html = sanitizeWiki(`<p>A bishop.</p><img src="https://upload.wikimedia.org/a.jpg" alt="Bishop"><script>alert(1)</script><a href="javascript:alert(1)">x</a>`);
    expect(html).toContain("upload.wikimedia.org/a.jpg");
    expect(html).toContain("A bishop.");
    expect(html).not.toContain("alert");
  });
  it("keeps the article html and its paragraphs so a passage can be quoted", () => {
    const article = `<p>A bishop is an ordained member of the clergy.</p><figure class="thumb"><img src="https://upload.wikimedia.org/wikipedia/commons/a.jpg" alt="Bishop"></figure>`;
    const doc = docFromHtml("<p>fallback</p>", { title: "Bishop", url: "https://en.wikipedia.org/wiki/Bishop", articleHtml: article });
    expect(doc.articleHtml).toContain("upload.wikimedia.org");
    expect(doc.blocks.map((b) => b.text)).toEqual(["A bishop is an ordained member of the clergy."]);
  });
});
