// Feed parsing: RSS 2.0 and Atom 1.0 into one flat entry shape.
// Feeds are untrusted input: DOCTYPE declarations (and with them any entity definitions) are
// removed before parsing, and the input is size-capped.
import { XMLParser } from "fast-xml-parser";

export interface FeedEntry {
  id: string;
  title: string;
  link: string;
  summary: string;
  published?: string;
  author?: string;
}

export const MAX_FEED_BYTES = 5_000_000;

const ARRAY_TAGS = new Set(["item", "entry", "link", "author"]);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (name) => ARRAY_TAGS.has(name),
});

/** Removes the DOCTYPE, including an internal subset, so no entity can be declared. */
function stripDoctype(xml: string): string {
  const start = xml.search(/<!DOCTYPE/i);
  if (start < 0) return xml;
  const open = xml.indexOf("[", start);
  const close = xml.indexOf(">", start);
  if (open >= 0 && (close < 0 || open < close)) {
    const end = xml.indexOf("]", open);
    const after = end < 0 ? -1 : xml.indexOf(">", end);
    return after < 0 ? xml.slice(0, start) : xml.slice(0, start) + xml.slice(after + 1);
  }
  return close < 0 ? xml.slice(0, start) : xml.slice(0, start) + xml.slice(close + 1);
}

type Node = unknown;

/** All text inside a parsed node: plain strings, "#text" of elements with attributes, nested children. */
function textOf(node: Node): string {
  if (node === undefined || node === null) return "";
  if (typeof node === "string") return node;
  if (typeof node === "number" || typeof node === "boolean") return String(node);
  if (Array.isArray(node)) return node.map(textOf).filter(Boolean).join(" ");
  if (typeof node === "object") {
    return Object.entries(node as Record<string, unknown>)
      .filter(([k]) => !k.startsWith("@_"))
      .map(([, v]) => textOf(v))
      .filter(Boolean)
      .join(" ");
  }
  return "";
}

function attr(node: Node, name: string): string | undefined {
  if (node && typeof node === "object") {
    const v = (node as Record<string, unknown>)[`@_${name}`];
    if (typeof v === "string") return v;
  }
  return undefined;
}

/** The parser decodes the five predefined entities but leaves numeric references alone. */
function decodeNumericRefs(s: string): string {
  return s.replace(/&#(x[0-9a-f]{1,6}|[0-9]{1,7});/gi, (m, ref: string) => {
    const code = ref[0] === "x" || ref[0] === "X" ? parseInt(ref.slice(1), 16) : parseInt(ref, 10);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : m;
  });
}

function field(obj: Record<string, unknown>, ...names: string[]): string {
  for (const n of names) {
    const t = decodeNumericRefs(textOf(obj[n])).trim();
    if (t) return t;
  }
  return "";
}

/** Date text to ISO 8601, or undefined when it is not a date. */
export function toIso(text: string): string | undefined {
  if (!text) return undefined;
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

/** Atom allows several links: prefer rel="alternate" (or no rel), else the first with an href. */
function atomLink(links: Node): string {
  const list = Array.isArray(links) ? links : links ? [links] : [];
  const withHref = list.filter((l) => attr(l, "href"));
  const pick =
    withHref.find((l) => (attr(l, "rel") ?? "alternate") === "alternate") ?? withHref[0];
  return pick ? (attr(pick, "href") ?? "").trim() : "";
}

function rssLink(links: Node): string {
  const list = Array.isArray(links) ? links : links ? [links] : [];
  for (const l of list) {
    const text = textOf(l).trim();
    if (text) return text;
    const href = attr(l, "href");
    if (href && (attr(l, "rel") ?? "alternate") === "alternate") return href.trim();
  }
  return "";
}

function authorName(authors: Node): string {
  const first = Array.isArray(authors) ? authors[0] : authors;
  if (first && typeof first === "object") return field(first as Record<string, unknown>, "name") || textOf(first).trim();
  return textOf(first).trim();
}

function toEntry(raw: Record<string, unknown>, atom: boolean): FeedEntry | null {
  const title = field(raw, "title");
  const link = atom ? atomLink(raw["link"]) : rssLink(raw["link"]);
  if (!title && !link) return null;
  const summary = atom
    ? field(raw, "summary", "content")
    : field(raw, "content:encoded", "description", "summary");
  const published = toIso(field(raw, "published", "pubDate", "dc:date", "updated", "date"));
  const author = authorName(raw["author"]) || field(raw, "dc:creator");
  const id = field(raw, "guid", "id") || link || title;
  return { id, title, link, summary, ...(published ? { published } : {}), ...(author ? { author } : {}) };
}

/** Pure: parses RSS 2.0 or Atom XML into entries. Throws only on input that is not XML at all. */
export function parseFeed(xml: string): FeedEntry[] {
  if (Buffer.byteLength(xml, "utf8") > MAX_FEED_BYTES) {
    throw new Error(`feed is larger than ${MAX_FEED_BYTES} bytes`);
  }
  const text = (xml.charCodeAt(0) === 0xfeff ? xml.slice(1) : xml).trim();
  if (!text.startsWith("<")) throw new Error("input is not XML");
  let doc: Record<string, unknown>;
  try {
    doc = parser.parse(stripDoctype(text)) as Record<string, unknown>;
  } catch (err) {
    throw new Error(`input is not XML: ${(err as Error).message}`, { cause: err });
  }

  const rss = doc["rss"] as Record<string, unknown> | undefined;
  const channel = rss?.["channel"] as Record<string, unknown> | undefined;
  const feed = doc["feed"] as Record<string, unknown> | undefined;
  const rdf = doc["rdf:RDF"] as Record<string, unknown> | undefined;

  const source = feed ?? channel ?? rdf;
  const rawItems = (feed ? feed["entry"] : (channel?.["item"] ?? rdf?.["item"])) as unknown;
  if (!source || !Array.isArray(rawItems)) return [];
  return rawItems
    .filter((r): r is Record<string, unknown> => typeof r === "object" && r !== null)
    .map((r) => toEntry(r, Boolean(feed)))
    .filter((e): e is FeedEntry => e !== null);
}
