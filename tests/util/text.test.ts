import { describe, expect, it } from "vitest";
import { clip, decodeEntities, escapeRegExp, foldForMatch, htmlToText, tidy } from "../../src/util/text.ts";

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
