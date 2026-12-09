import { describe, expect, it } from "vitest";
import { MAX_TAG_CHARS, anchorTagAttributes, anchors, jsonLdScripts } from "../../src/sources/html-scan.ts";
import { parseCareersHtml } from "../../src/sources/careers-page.ts";

// The single regexes these scanners replace. On small inputs they are fast, so they serve as the
// reference for what the scanners must find.
const OLD_ANCHOR = /<a\b([^>]{0,2000})>([\s\S]{0,2000}?)<\/a\s*>/gi;
const OLD_JSON_LD = /<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi;

/** Deterministic pseudo-random markup soup built from the tokens that matter to the scanners. */
function soup(seed: number, length: number): string {
  const tokens = [
    "<a", "<a ", "<a>", "<A HREF='/jobs/1'>", ' href="/jobs/2"', ">", "</a>", "</A >", "</a", "x", " ", "\n", "<b>", "<abbr>",
    "<script>", '<script type="application/ld+json">', "<SCRIPT TYPE=application/ld+json>", "</script>", "</script >", "{}", "<",
  ];
  let state = seed;
  let out = "";
  while (out.length < length) {
    state = (state * 1103515245 + 12345) % 2147483648;
    out += tokens[state % tokens.length];
  }
  return out;
}

const meta = { pageUrl: "https://kestrelhealth.example/careers", company: "Kestrel Health", sourceId: "careers-demo", fetchedAt: "2026-12-09T08:00:00.000Z" };

/** Adversarial pages: each repeats one fragment to about 1 MB with no structure to latch on to. */
const HOSTILE = ["<a", "<a ", "<a>", "<a href=", '<a href="/jobs/x">', "</a", "<script", "<script>", '<script type="application/ld+json">', "<a<script>", '<a x="<a">'];
const megabyte = (unit: string) => unit.repeat(Math.ceil(1_000_000 / unit.length));

function elapsedMs(f: () => unknown): number {
  const t = performance.now();
  f();
  return performance.now() - t;
}

describe("anchors", () => {
  it("finds exactly what the old anchor regex found, on many random pages", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const html = soup(seed, 400);
      const expected = [...html.matchAll(OLD_ANCHOR)].map((m) => ({ attrs: m[1], inner: m[2] }));
      expect([...anchors(html)], `seed ${seed}`).toEqual(expected);
    }
  });

  it("skips an anchor whose tag or text is over the limit, but still finds one nested inside it", () => {
    const long = "x".repeat(MAX_TAG_CHARS + 1);
    expect([...anchors(`<a title="${long}">t</a>`)]).toEqual([]);
    expect([...anchors(`<a name="top">${long}<a href="/jobs/1">Engineer</a>`)]).toEqual([{ attrs: ' href="/jobs/1"', inner: "Engineer" }]);
  });

  it("ignores text past the first megabyte", () => {
    expect([...anchors(`${" ".repeat(1_000_000)}<a href="/jobs/1">Engineer</a>`)]).toEqual([]);
  });
});

describe("jsonLdScripts", () => {
  it("finds exactly what the old JSON-LD regex found, on many random pages", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const html = soup(seed, 400);
      const expected = [...html.matchAll(OLD_JSON_LD)].map((m) => m[1]);
      expect(jsonLdScripts(html), `seed ${seed}`).toEqual(expected);
    }
  });

  it("skips script tags with absurdly long attributes", () => {
    expect(jsonLdScripts(`<script type="application/ld+json" data-x="${"x".repeat(MAX_TAG_CHARS)}">{}</script>`)).toEqual([]);
  });
});

describe("anchorTagAttributes", () => {
  it("yields each opening tag once and does not rescan inside a tag", () => {
    expect([...anchorTagAttributes('<a href="/a"><a<a href="/b"><abbr><a\nhref="/c">')]).toEqual([' href="/a"', '<a href="/b"', '\nhref="/c"']);
  });
});

describe("scanning hostile pages stays linear", () => {
  it.each(HOSTILE)("1 MB of %j takes well under 2 s", (unit) => {
    const html = megabyte(unit);
    const ms = elapsedMs(() => {
      Array.from(anchors(html));
      Array.from(anchorTagAttributes(html));
      jsonLdScripts(html);
      parseCareersHtml(html, meta);
    });
    expect(ms).toBeLessThan(2000);
  });
});
