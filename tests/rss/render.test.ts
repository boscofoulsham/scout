import { describe, expect, it } from "vitest";
import { parseFeed, type FeedEntry } from "../../src/sources/rss/index.ts";
import { renderFeed } from "../../src/sources/rss/render.ts";

const entries: FeedEntry[] = [
  { id: "a-1", title: "Product Analyst at Kestrel Health", link: "https://jobs.board.example/roles/1?x=1&y=2", summary: "<p>Fish & chips, \"quoted\", 'single' and <b>bold</b>.</p>", published: "2026-12-08T09:30:00.000Z", author: "Sam Sample" },
  { id: "https://jobs.board.example/roles/2", title: "Tom & Jerry <Ltd>: Data Engineer", link: "https://jobs.board.example/roles/2", summary: "" },
  { id: "x", title: "Unicode £ € naïve", link: "https://jobs.board.example/roles/3", summary: "Line one\nLine two", published: "2026-12-07T00:00:00.000Z" },
];
const meta = { title: "Example & Sons <jobs>", link: "https://jobs.board.example/" };

describe("renderFeed", () => {
  it.each(["rss", "atom"] as const)("round-trips through parseFeed as %s", (format) => {
    const xml = renderFeed(entries, { ...meta, format });
    expect(parseFeed(xml)).toEqual(entries);
  });

  it("defaults to RSS 2.0", () => {
    const xml = renderFeed(entries, meta);
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<rss version="2.0"/);
    expect(xml).toContain("<channel>");
  });

  it("renders Atom with the Atom namespace and an alternate link", () => {
    const xml = renderFeed(entries, { ...meta, format: "atom" });
    expect(xml).toContain('<feed xmlns="http://www.w3.org/2005/Atom">');
    expect(xml).toContain('<link rel="alternate" href="https://jobs.board.example/roles/1?x=1&amp;y=2"/>');
    expect(xml).toContain("<updated>2026-12-08T09:30:00.000Z</updated>");
  });

  it("escapes markup in titles, links and summaries", () => {
    const xml = renderFeed(entries, meta);
    expect(xml).toContain("<title>Example &amp; Sons &lt;jobs&gt;</title>");
    expect(xml).toContain("Tom &amp; Jerry &lt;Ltd&gt;");
    expect(xml).not.toContain("<b>bold</b>");
  });

  it("drops characters XML 1.0 cannot carry", () => {
    const xml = renderFeed([{ id: "1", title: "a\u0000b\u0008c", link: "https://n.example/1", summary: "" }], meta);
    expect(xml).not.toContain("\u0000");
    expect(xml).not.toContain("\u0008");
    expect(parseFeed(xml)[0]?.title).toBe("abc");
  });

  it("renders an empty feed that still parses", () => {
    expect(parseFeed(renderFeed([], meta))).toEqual([]);
    expect(parseFeed(renderFeed([], { ...meta, format: "atom" }))).toEqual([]);
  });

  it("is deterministic", () => {
    expect(renderFeed(entries, meta)).toBe(renderFeed(entries, meta));
    expect(renderFeed(entries, { ...meta, format: "atom" })).toBe(renderFeed(entries, { ...meta, format: "atom" }));
  });
});
