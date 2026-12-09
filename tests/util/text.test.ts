import { describe, expect, it } from "vitest";
import { findWatchEntries, watchHandle } from "../../src/util/id.ts";
import { expectLinearTime, repeatTo } from "../helpers/timing.ts";
import { clip, decodeEntities, escapeRegExp, foldForMatch, htmlToText, singleLine, stripControls, tidy } from "../../src/util/text.ts";

describe("decodeEntities", () => {
  it("decodes named, decimal and hex references", () => {
    expect(decodeEntities("Fish &amp; chips &#163;5 &#x20AC;6 &pound;7")).toBe("Fish & chips £5 €6 £7");
  });
  it("leaves unknown or out-of-range references alone", () => {
    expect(decodeEntities("&bogus; &#99999999;")).toBe("&bogus; &#99999999;");
  });
});

describe("htmlToText", () => {
  it("drops scripts and styles and keeps list structure", () => {
    const html = "<style>p{}</style><p>About us</p><ul><li>One</li><li>Two</li></ul><script>alert(1)</script>";
    expect(htmlToText(html)).toBe("About us\n\n- One\n- Two");
  });
  it("removes inline tags without leaving a gap before punctuation", () => {
    expect(htmlToText("<p>Join <strong>Acme</strong>. We <a href='/x'>hire</a>!</p>")).toBe("Join Acme. We hire!");
  });
  it("turns br into newlines and strips attributes", () => {
    expect(htmlToText('<p class="x">a<br/>b</p>')).toBe("a\nb");
  });
  it("replaces em dashes and caps output length", () => {
    expect(htmlToText("<p>a \u2014 b</p>")).toBe("a - b");
    expect(htmlToText("<p>" + "x".repeat(100) + "</p>", 10)).toHaveLength(10);
  });
  it("drops comments and every kind of raw element, whatever the case of the closing tag", () => {
    expect(htmlToText("a<!-- hidden -->b")).toBe("a b");
    expect(htmlToText("a<STYLE>p{}</style >b<noscript>x</NOSCRIPT>c<template><p>t</p></template>d")).toBe("a b c d");
    expect(htmlToText("<script>var s = '<!--';</script>shown<!-- -->")).toBe("shown");
  });
  it("leaves an unclosed comment or script as text, and keeps reading after it", () => {
    expect(htmlToText("a <!-- no end")).toBe("a <!-- no end");
    expect(htmlToText("<script>x = 1; <p>after</p>")).toBe("x = 1; after");
    expect(htmlToText("<script>one</script>a<script>no end")).toBe("a no end");
  });
  it("reads br and li with attributes, and keeps a stray < that starts no tag", () => {
    expect(htmlToText('a<br class="x">b<li class="y">c')).toBe("a\nb\n- c");
    expect(htmlToText("1 < 2 and 3")).toBe("1 < 2 and 3");
  });
  it("leaves a tag longer than 2000 characters as text instead of searching across the page", () => {
    const out = htmlToText(`<p title="${"x".repeat(2001)}">a</p>`);
    expect(out.startsWith('<p title="xxx')).toBe(true);
    expect(out.endsWith('">a')).toBe(true);
  });
});

describe("htmlToText on hostile input stays linear", () => {
  const units = ["<!--", "<!-- -->", "<script>", "<script", "</script", "<style>", "<li", "<br", "<b", "</p", "<", "<a href=", "&amp", "-->"];

  // maxChars as large as the input, so the whole input is scanned rather than the default cut.
  const read = (html: string) => htmlToText(html, html.length);

  it.each(units)("200 KB of %j takes time in proportion to its size", (unit) => {
    expectLinearTime((n) => repeatTo(unit, n), read, 200_000);
  });

  it.each(units)("1 MB of %j takes time in proportion to its size", (unit) => {
    expectLinearTime((n) => repeatTo(unit, n), read);
  });
});

describe("helpers", () => {
  it("tidies whitespace and blank lines", () => {
    expect(tidy("  a  \n\n\n\n b ")).toBe("a\n\nb");
  });
  it("escapes regular expression characters", () => {
    expect(new RegExp(escapeRegExp("c++ (senior)")).test("c++ (senior)")).toBe(true);
  });
  it("folds accents and punctuation", () => {
    expect(foldForMatch("Café-Noir, Ltd.")).toBe("cafe noir ltd");
  });
  it("clips on a word boundary", () => {
    expect(clip("the quick brown fox", 12)).toBe("the quick...");
    expect(clip("short", 12)).toBe("short");
  });
});

describe("shortId", () => {
  it("is a stable 7-character hex handle that differs for ids sharing a prefix", async () => {
    const { shortId } = await import("../../src/util/id.ts");
    const a = shortId("ashby:kestrel-health-demo:1");
    expect(a).toMatch(/^[0-9a-f]{7}$/);
    expect(shortId("ashby:kestrel-health-demo:1")).toBe(a);
    expect(shortId("ashby:kestrel-health-demo:2")).not.toBe(a);
  });
});

describe("stripControls", () => {
  const ESC = "\u001b";

  it("removes terminal escapes, title and hyperlink sequences lose their ESC so they cannot act", () => {
    const hostile = `Engineer${ESC}]0;owned${ESC}\\${ESC}[2J${ESC}]8;;https://phish.example${ESC}\\Apply${ESC}]8;;${ESC}\\`;
    const out = stripControls(hostile);
    expect(out).not.toContain(ESC);
    expect(out).not.toMatch(/\p{Cc}/u);
    expect(out.startsWith("Engineer")).toBe(true);
  });

  it("removes C1 controls, DEL and bidi marks, overrides and isolates", () => {
    const bidi = "\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069";
    expect(stripControls(`a\u0000b\u007fc\u009bd${bidi}e`)).toBe("abcde");
  });

  it("turns every kind of line separator into a newline and keeps tabs", () => {
    expect(stripControls("a\r\nb\rc\u0085d\u2028e\u2029f")).toBe("a\nb\nc\nd\ne\nf");
    expect(stripControls("a\tb\vc\fd")).toBe("a\tb c d");
  });

  it("runs inside tidy and htmlToText, so every source gets it", () => {
    expect(tidy(`x${ESC}[31my\u0085z`)).toBe("x[31my\nz");
    expect(htmlToText("<p>a&#27;[2Jb&#x202E;c</p>")).toBe("a[2Jbc");
  });

  it("singleLine flattens all of it onto one line", () => {
    expect(singleLine(`  a\u0085- [stated] b\u2028c${ESC}[0m  `)).toBe("a - [stated] b c[0m");
  });
});

describe("watchlist handles", () => {
  it("are 7 hex characters, stable, and the same for names that fold alike", () => {
    const h = watchHandle("Larkspur Labs");
    expect(h).toMatch(/^[0-9a-f]{7}$/);
    expect(watchHandle("larkspur  labs")).toBe(h);
    expect(watchHandle("Heron Works")).not.toBe(h);
  });

  it("keeps names with no Latin letters apart", () => {
    expect(watchHandle("株式会社")).not.toBe(watchHandle("合同会社"));
  });

  it("stay plain hex for a name built to run a shell command", () => {
    expect(watchHandle("$(touch${IFS}/tmp/scout-pwned)")).toMatch(/^[0-9a-f]{7}$/);
  });

  it("find entries by exact name first, then by handle, and report every match", () => {
    const entries = [{ name: "Larkspur Labs" }, { name: "Heron Works" }];
    expect(findWatchEntries(entries, " larkspur labs ")).toEqual([entries[0]]);
    expect(findWatchEntries(entries, watchHandle("Heron Works"))).toEqual([entries[1]]);
    expect(findWatchEntries(entries, watchHandle("Heron Works").toUpperCase())).toEqual([entries[1]]);
    expect(findWatchEntries(entries, "Nobody Ltd")).toEqual([]);
    const twins = [{ name: "Acme Ltd" }, { name: "Acme, Ltd" }];
    expect(findWatchEntries(twins, watchHandle("Acme Ltd"))).toHaveLength(2);
  });
});
