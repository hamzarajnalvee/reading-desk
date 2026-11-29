import { describe, expect, it } from "vitest";
import { extractArticle } from "./extract";

const page = (body: string, head = "") => `<!doctype html><html><head><title>Page title</title>${head}</head><body>${body}</body></html>`;
const para = (n: number) => Array.from({ length: n }, (_, i) => `<p>Paragraph ${i + 1} explains how card payments are authorised, cleared and settled between the issuer, the network and the acquirer, with enough words to look like an article.</p>`).join("");

describe("extractArticle", () => {
  it("keeps the article and drops navigation and footers", () => {
    const r = extractArticle(page(`<nav><a href="/">Home</a><a href="/pricing">Pricing</a></nav><article><h1>3D Secure</h1>${para(8)}</article><footer>© Company</footer>`, '<meta property="og:site_name" content="Example Docs">'), "https://example.com/3ds");
    expect(r.title).toBe("Page title");
    expect(r.site).toBe("Example Docs");
    expect(r.html).toContain("Paragraph 8 explains");
    expect(r.html).not.toContain("Pricing");
    expect(r.html).not.toContain("© Company");
    expect(r.warning).toBeUndefined();
    expect(r.articleHtml).toBeUndefined();
  });
  it("keeps a wikipedia article's images and drops scripts and edit links", () => {
    const html = page(`<div id="mw-content-text"><div class="mw-parser-output"><p>A bishop is an ordained member of the clergy who supervises a diocese and teaches the faith across the church.</p><figure class="thumb tright"><img src="//upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Bishop.jpg" alt="A bishop"></figure><span class="mw-editsection"><a href="/w/index.php">edit</a></span><script>alert(1)</script></div></div>`);
    const r = extractArticle(html, "https://en.wikipedia.org/wiki/Bishop");
    expect(r.articleHtml).toContain("https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Bishop.jpg");
    expect(r.articleHtml).toContain("ordained member");
    expect(r.articleHtml).not.toContain("alert");
    expect(r.articleHtml).not.toContain(">edit<");
  });
  it("warns when very little text was found", () => {
    const r = extractArticle(page("<main><p>Short page with almost nothing on it.</p></main>"), "https://example.com/x");
    expect(r.warning).toMatch(/Open the original/);
  });
  it("warns when the extract looks like letter salad", () => {
    const junk = Array.from({ length: 12 }, () => "<p>AHDHDIKKSBH XQZTRMNP BCDFGKLM QWRTYPZX VBNMKLJH ZXCVBNML</p>").join("");
    const r = extractArticle(page(`<article><h1>Broken PDF dump</h1>${junk}</article>`), "https://example.com/junk");
    expect(r.warning).toMatch(/garbled/);
  });
  it("keeps links so they can be followed as branches", () => {
    const r = extractArticle(page(`<article>${para(6)}<p>Read the <a href="https://example.com/pci.pdf">PCI DSS summary</a> for details about scope and the twelve requirements that apply to merchants.</p></article>`), "https://example.com/a");
    expect(r.html).toContain('href="https://example.com/pci.pdf"');
  });
});
