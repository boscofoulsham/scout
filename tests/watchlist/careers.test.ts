import { describe, expect, it } from "vitest";
import { countJobLinks, hasJobPostingJsonLd, looksLikeJobList } from "../../src/watchlist/careers.ts";

describe("careers page evidence", () => {
  it("counts distinct job links, absolute or relative, ignoring fragments, queries and other paths", () => {
    const html = [
      '<a href="/jobs/data-engineer">Data</a>',
      '<a class="x" href="https://kestrelhealth.example/careers/designer?src=home">Design</a>',
      "<a href='/en-gb/roles/analyst'>Analyst</a>",
      '<a href="/jobs/data-engineer?ref=2">Again</a>',
      '<a href="/about">About</a>',
      '<a href="#jobs">Jump</a>',
    ].join("");
    expect(countJobLinks(html)).toBe(3);
    expect(looksLikeJobList(html)).toBe(true);
  });

  it("finds JobPosting JSON-LD, nested or not, and ignores broken blocks", () => {
    expect(hasJobPostingJsonLd('<script type="application/ld+json">{"@graph":[{"@type":"JobPosting"}]}</script>')).toBe(true);
    expect(hasJobPostingJsonLd('<script type=application/ld+json>{broken</script><script type="application/ld+json">{"@type":"Organization"}</script>')).toBe(false);
  });

  it.each(["<a", "<a ", "<a href=", '<a href="/jobs/', "<script", '<script type="application/ld+json">', "<a<script>"])(
    "1 MB of %j takes well under 2 s",
    (unit) => {
      const html = unit.repeat(Math.ceil(1_000_000 / unit.length));
      const t = performance.now();
      looksLikeJobList(html);
      countJobLinks(html);
      expect(performance.now() - t).toBeLessThan(2000);
    },
  );
});
