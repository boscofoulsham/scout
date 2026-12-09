// Condition evaluation. Semantics: src/config/schema.ts (Condition) and docs/DESIGN.md (Scoring).

import type { Condition, LeafCondition } from "../config/schema.ts";
import { extract } from "../extract/index.ts";
import type { Extraction, ExtractionField, Lead } from "../types.ts";
import { clip } from "../util/text.ts";
import { compileRegex, findPhrase } from "./match.ts";

export interface ConditionResult {
  matched: boolean;
  reason: string;
}

type Value = string | number | boolean;

/** Fields too long to quote in a reason; reasons name them instead. */
const LONG_FIELDS = new Set(["description", "text"]);
/** Bound on text handed to a config regex, so one huge page cannot stall a run. */
const MAX_MATCH_TEXT = 100_000;
const MAX_REASON = 200;

const extracted = new WeakMap<Lead, Extraction>();

/** The lead's extraction, computed (and remembered per lead object) when the lead has none. */
export function leadExtraction(lead: Lead): Extraction {
  if (lead.extraction) return lead.extraction;
  let e = extracted.get(lead);
  if (!e) {
    e = extract(`${lead.title}\n${lead.description}`, { title: lead.title, location: lead.location });
    extracted.set(lead, e);
  }
  return e;
}

function fieldValue(field: string, lead: Lead): Value | null {
  if (field.startsWith("extraction.")) {
    return leadExtraction(lead)[field.slice("extraction.".length) as ExtractionField]?.value ?? null;
  }
  switch (field) {
    case "title":
      return lead.title;
    case "company":
      return lead.company;
    case "location":
      return lead.location ?? null;
    case "description":
      return lead.description;
    case "text":
      return `${lead.title}\n${lead.description}`;
    case "source":
      return [...new Set(lead.sources.flatMap((s) => [s.sourceId, s.sourceType]))].join(" ");
    case "kind":
      return lead.kind;
    case "url":
      return lead.url;
    default: {
      // extra.<key>: source-specific fields carried over from the first source; missing when absent.
      const v = lead.extra?.[field.slice("extra.".length)];
      return v === undefined ? null : v;
    }
  }
}

const show = (v: Value): string => clip(String(v).replace(/\s+/g, " ").trim(), 60);
const quote = (v: Value): string => `"${show(v)}"`;

function quoteList(items: readonly string[]): string {
  const shown = items.slice(0, 3).map(quote).join(", ");
  return items.length > 3 ? `${shown} and ${items.length - 3} more` : shown;
}

/** "location is Berlin" for short fields, just "text" for long ones. */
function describe(field: string, value: Value): string {
  return LONG_FIELDS.has(field) ? field : `${field} is ${show(value)}`;
}

/**
 * Finds a phrase in the value. Extraction values are enums or numbers, so they compare whole:
 * "seed" must not match inside "pre-seed".
 */
function phraseFinder(field: string, value: Value): (phrase: string) => string | null {
  const text = String(value).slice(0, MAX_MATCH_TEXT);
  if (field.startsWith("extraction.")) {
    return (p) => (text.toLowerCase() === p.trim().toLowerCase() ? text : null);
  }
  return (p) => findPhrase(text, p);
}

function asNumber(v: Value): number | null {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function sameValue(v: Value, want: string | number | boolean): boolean {
  if (typeof want === "number") return asNumber(v) === want;
  return String(v).trim().toLowerCase() === String(want).trim().toLowerCase();
}

function leafTests(c: LeafCondition, value: Value): ConditionResult[] {
  const field = c.field;
  const find = phraseFinder(field, value);
  const out: ConditionResult[] = [];
  if (c.any) {
    const hit = c.any.map(find).find((m) => m !== null);
    out.push(
      hit != null
        ? { matched: true, reason: `${field} matches ${quote(hit)}` }
        : { matched: false, reason: `${describe(field, value)}, no match for ${quoteList(c.any)}` },
    );
  }
  if (c.all) {
    const lacking = c.all.find((p) => find(p) === null);
    out.push(
      lacking === undefined
        ? { matched: true, reason: `${field} matches all of ${quoteList(c.all)}` }
        : { matched: false, reason: `${describe(field, value)}, lacks ${quote(lacking)}` },
    );
  }
  if (c.none) {
    const hit = c.none.map(find).find((m) => m !== null);
    out.push(
      hit != null
        ? { matched: false, reason: `${field} matches ${quote(hit)}` }
        : { matched: true, reason: `${field} has none of ${quoteList(c.none)}` },
    );
  }
  if (c.regex !== undefined) {
    const m = compileRegex(c.regex).exec(String(value).slice(0, MAX_MATCH_TEXT));
    out.push(
      m
        ? { matched: true, reason: `${field} matches /${c.regex}/ (${quote(m[0])})` }
        : { matched: false, reason: `${describe(field, value)}, no match for /${c.regex}/` },
    );
  }
  for (const [op, bound] of [
    [">=", c.gte],
    ["<=", c.lte],
  ] as const) {
    if (bound === undefined) continue;
    const n = asNumber(value);
    if (n === null) {
      out.push({ matched: false, reason: `${describe(field, value)}, not a number` });
      continue;
    }
    const ok = op === ">=" ? n >= bound : n <= bound;
    out.push({ matched: ok, reason: ok ? `${field} is ${n} (${op} ${bound})` : `${field} is ${n}, wanted ${op} ${bound}` });
  }
  if (c.eq !== undefined) {
    const ok = sameValue(value, c.eq);
    out.push({ matched: ok, reason: ok ? `${field} is ${show(value)}` : `${describe(field, value)}, wanted ${show(c.eq)}` });
  }
  return out;
}

function evalLeaf(c: LeafCondition, lead: Lead): ConditionResult {
  const value = fieldValue(c.field, lead);
  if (value === null || (typeof value === "string" && value.trim() === "")) {
    return c.missing === "pass"
      ? { matched: true, reason: `${c.field} is missing (allowed)` }
      : { matched: false, reason: `${c.field} is missing` };
  }
  const tests = leafTests(c, value);
  const failed = tests.find((t) => !t.matched);
  if (failed) return failed;
  return { matched: true, reason: tests.map((t) => t.reason).join("; ") };
}

const joinReasons = (rs: ConditionResult[]): string => clip(rs.map((r) => r.reason).join("; "), MAX_REASON);

/** Evaluates one condition against a lead. reason quotes what matched or says what was missing. */
export function evalCondition(cond: Condition, lead: Lead): ConditionResult {
  if ("any_of" in cond) {
    const seen: ConditionResult[] = [];
    for (const c of cond.any_of) {
      const r = evalCondition(c, lead);
      if (r.matched) return r;
      seen.push(r);
    }
    return { matched: false, reason: joinReasons(seen) };
  }
  if ("all_of" in cond) {
    const seen: ConditionResult[] = [];
    for (const c of cond.all_of) {
      const r = evalCondition(c, lead);
      if (!r.matched) return r;
      seen.push(r);
    }
    return { matched: true, reason: joinReasons(seen) };
  }
  if ("not" in cond) {
    // The inner reason already states the fact that decided it, e.g. `title matches "senior"`.
    const r = evalCondition(cond.not, lead);
    return { matched: !r.matched, reason: r.reason };
  }
  const r = evalLeaf(cond, lead);
  return { matched: r.matched, reason: clip(r.reason, MAX_REASON) };
}
