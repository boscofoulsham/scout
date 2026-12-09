// Minimal edits to a pipeline YAML file, made by splicing text at the positions the yaml parser reports.
// Re-serialising the whole document would reflow folded text and realign flow maps, so a proposal would
// touch lines nobody asked to change. Splicing leaves every other byte, comment and blank line alone.

import { isMap, isScalar, isSeq, parseDocument, type Pair, type YAMLMap, type YAMLSeq } from "yaml";

type Range = [number, number, number];
type Plain = string | number | boolean | Plain[] | { [key: string]: Plain };

export interface ExcludeRuleText {
  id: string;
  description: string;
  field: "title";
  any: string[];
}

function rangeOf(node: { range?: Range | null } | null | undefined, what: string): Range {
  if (!node?.range) throw new Error(`cannot locate ${what} in the YAML text`);
  return node.range;
}

const lineStart = (text: string, at: number): number => text.lastIndexOf("\n", at - 1) + 1;
const column = (text: string, at: number): number => at - lineStart(text, at);

/** End of the line holding the last real character before `rangeEnd`, so trailing comments stay in place. */
function endOfContentLine(text: string, rangeEnd: number): number {
  let end = rangeEnd;
  while (end > 0 && /\s/.test(text[end - 1] ?? "")) end--;
  const newline = text.indexOf("\n", end);
  const stop = newline < 0 ? text.length : newline;
  return stop > 0 && text[stop - 1] === "\r" ? stop - 1 : stop;
}

const eolOf = (text: string): string => (text.includes("\r\n") ? "\r\n" : "\n");

const RESERVED_WORDS = new Set(["true", "false", "null", "yes", "no", "on", "off", "y", "n"]);

/** Identifiers stay bare; anything else is quoted. Strings inside lists are always quoted, as in hand-written pipelines. */
function scalar(v: string | number | boolean, quoteStrings: boolean): string {
  if (typeof v !== "string") return String(v);
  const bare = !quoteStrings && /^[a-z][a-z0-9_-]*(\.[a-z0-9_-]+)*$/i.test(v) && !RESERVED_WORDS.has(v.toLowerCase());
  return bare ? v : JSON.stringify(v);
}

function flow(v: Plain, inList = false): string {
  if (Array.isArray(v)) return `[${v.map((x) => flow(x, true)).join(", ")}]`;
  if (typeof v === "object") return `{ ${Object.entries(v).map(([k, x]) => `${k}: ${flow(x)}`).join(", ")} }`;
  return scalar(v, inList);
}

/** Block-style lines for a mapping, with scalar lists kept inline the way hand-written pipelines have them. */
function mappingLines(value: { [key: string]: Plain }): string[] {
  return Object.entries(value).flatMap(([key, v]): string[] => {
    if (Array.isArray(v) && v.some((x) => typeof x === "object")) {
      return [`${key}:`, ...v.flatMap((item) => itemLines(item).map((l) => `  ${l}`))];
    }
    if (typeof v === "object" && !Array.isArray(v)) return [`${key}:`, ...mappingLines(v).map((l) => `  ${l}`)];
    return [`${key}: ${flow(v)}`];
  });
}

function itemLines(item: Plain): string[] {
  if (typeof item !== "object" || Array.isArray(item)) return [`- ${flow(item)}`];
  return mappingLines(item).map((l, i) => (i === 0 ? `- ${l}` : `  ${l}`));
}

function keyOf(pair: Pair): string | undefined {
  return isScalar(pair.key) ? String(pair.key.value) : undefined;
}

function pairFor(map: YAMLMap, key: string): Pair | undefined {
  return map.items.find((p) => keyOf(p) === key);
}

function criteriaMap(text: string): YAMLMap {
  const criteria = parseDocument(text).get("criteria", true);
  if (!isMap(criteria)) throw new Error("the pipeline file has no criteria mapping to edit");
  return criteria;
}

/** Adds `key: value` to a mapping, in whichever style (block or flow) the mapping is written in. */
function insertPair(text: string, map: YAMLMap, key: string, value: Plain): string {
  const [, mapEnd] = rangeOf(map, "a mapping");
  if (map.flow) {
    const close = mapEnd - 1;
    const at = text.slice(0, close).trimEnd().length;
    return `${text.slice(0, at)}${map.items.length ? ", " : ""}${key}: ${flow(value)}${text.slice(at)}`;
  }
  const first = map.items[0];
  const last = map.items[map.items.length - 1];
  if (!first || !last) throw new Error("cannot add to an empty block mapping");
  const indent = " ".repeat(column(text, rangeOf(first.key as { range?: Range }, "a key")[0]));
  const tail = (last.value ?? last.key) as { range?: Range };
  const at = endOfContentLine(text, rangeOf(tail, "a value")[1]);
  const eol = eolOf(text);
  const lines = mappingLines({ [key]: value }).map((l) => `${indent}${l}`);
  return `${text.slice(0, at)}${eol}${lines.join(eol)}${text.slice(at)}`;
}

function appendItem(text: string, seq: YAMLSeq, item: Plain, keyIndent: number): string {
  const eol = eolOf(text);
  const [start, end] = rangeOf(seq, "a list");
  if (seq.flow) {
    if (seq.items.length === 0) {
      // `exclude: []` becomes a block list so the new rule is readable.
      const before = text.slice(0, start).trimEnd();
      const lines = itemLines(item).map((l) => `${" ".repeat(keyIndent + 2)}${l}`);
      return `${before}${eol}${lines.join(eol)}${text.slice(end)}`;
    }
    const at = text.slice(0, end - 1).trimEnd().length;
    return `${text.slice(0, at)}, ${flow(item)}${text.slice(at)}`;
  }
  const firstItem = seq.items[0] as { range?: Range } | undefined;
  const dash = text.lastIndexOf("-", rangeOf(firstItem, "a list item")[0]);
  const indent = " ".repeat(column(text, dash));
  const at = endOfContentLine(text, end);
  const lines = itemLines(item).map((l) => `${indent}${l}`);
  return `${text.slice(0, at)}${eol}${lines.join(eol)}${text.slice(at)}`;
}

export function addExcludeRule(text: string, rule: ExcludeRuleText): string {
  const criteria = criteriaMap(text);
  const item: Plain = { id: rule.id, description: rule.description, when: { field: rule.field, any: rule.any } };
  const pair = pairFor(criteria, "exclude");
  if (!pair) return insertPair(text, criteria, "exclude", [item]);
  if (!isSeq(pair.value)) throw new Error("criteria.exclude is not a list, so scout cannot add a rule to it");
  return appendItem(text, pair.value, item, column(text, rangeOf(pair.key as { range?: Range }, "criteria.exclude")[0]));
}

/** Marks a must rule `soft: true`. A failed soft rule caps a lead at stretch instead of making it a near-miss. */
export function softenMustRule(text: string, ruleId: string): string {
  const must = criteriaMap(text).get("must", true);
  if (!isSeq(must)) throw new Error("criteria.must is not a list");
  const rule = must.items.find((r) => isMap(r) && r.get("id") === ruleId);
  if (!isMap(rule)) throw new Error(`must rule "${ruleId}" is not in the YAML text`);
  const existing = pairFor(rule, "soft");
  if (existing) {
    const [s, e] = rangeOf(existing.value as { range?: Range }, "soft");
    return `${text.slice(0, s)}true${text.slice(e)}`;
  }
  return insertPair(text, rule, "soft", true);
}

export function setFitThreshold(text: string, fit: number): string {
  const criteria = criteriaMap(text);
  const thresholds = pairFor(criteria, "thresholds")?.value;
  if (!isMap(thresholds)) return insertPair(text, criteria, "thresholds", { fit });
  const existing = pairFor(thresholds, "fit");
  if (existing) {
    const [s, e] = rangeOf(existing.value as { range?: Range }, "thresholds.fit");
    return `${text.slice(0, s)}${fit}${text.slice(e)}`;
  }
  return insertPair(text, thresholds, "fit", fit);
}

/** Throws when a spliced result no longer parses, so a bad edit never reaches the user as a proposal. */
export function assertParses(text: string, file: string): void {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) throw new Error(`${file} is not valid YAML: ${doc.errors[0]?.message ?? "unknown error"}`);
}
