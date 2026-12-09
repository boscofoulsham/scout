// Pay range, currency and period.
//
// Steps, in order:
// 1. Tokenise every amount: optional currency prefix, number, optional k or million suffix,
//    optional currency suffix ("£55k", "GBP 55", "60.000 €", "65k", "45000 GBP", "55k euros").
// 2. Join two tokens separated by "-", "to" (or "and" after "between") into a range.
//    A currency on either bound applies to both ("38000 to 45000 GBP", "£45-55k").
// 3. Drop candidates that are not pay: millions, funding, investors' cheques and tickets, fund
//    sizes, revenue, budgets and allowances, counts of users or customers, and bare numbers with
//    neither a currency nor a salary word nearby.
// 4. Keep a currency amount only when something says it is compensation for a role: a salary word
//    before it in the same sentence or as a heading on the line above ("Salary" then a line
//    "£45,000 - £55,000"), a pay period, "plus equity" or "DOE" right after it, a range or limit
//    with a currency that is a line or sentence on its own, or a text that reads like a job posting
//    ("the role", "you will", "we're hiring"). A deal announcement that says "writes first cheques of £500k" has none of these.
// 5. Rank the rest: a salary word before it, a stated period, a range, a currency. Earliest wins ties.
//    On-target earnings rank below everything else, so "OTE £70k (base £45k)" gives the base; the
//    evidence then quotes both when they sit close together on one line.
// 6. Read the period right after the amount ("per day", "/hour", "p.a."), then before it ("day rate").
//    Without one, amounts of 10,000 or more are annual.
//
// A commission-only role ("no basic salary") has no pay, whatever its earnings examples say.

import type { PayPeriod } from "../types.ts";
import { MAX_EVIDENCE, after, before, hits, snippet, type Hit } from "./evidence.ts";
import { parseAmount } from "./numbers.ts";

export interface Pay {
  min: number | null;
  max: number | null;
  currency: string | null;
  period: PayPeriod | null;
  evidence: string;
}

const AMOUNT = new RegExp(
  String.raw`(?<![A-Za-z0-9.,$£€])` +
    String.raw`(?<pre>US\$|£|\$|€|\b(?:GBP|USD|EUR)[ \u00a0]?)?` +
    String.raw`(?<num>\d{1,3}(?:[,.\u00a0\u202f ]\d{3}(?!\d))+(?:[.,]\d{1,2}(?!\d))?|\d{1,9}(?:[.,]\d{1,2}(?!\d))?)` +
    String.raw`(?:(?<k>[ \u00a0]?k(?![a-z]))|(?<big>[ \u00a0]?(?:m|mn|bn|million|billion)\b))?` +
    String.raw`(?<post>[ \u00a0]?(?:GBP|USD|EUR|pounds?(?:[ \u00a0]sterling)?|sterling|euros?|(?:US[ \u00a0])?dollars?)\b|[ \u00a0]?€)?`,
  "gi",
);

const CURRENCY: Record<string, string> = {
  "£": "GBP",
  $: "USD",
  us$: "USD",
  "€": "EUR",
  gbp: "GBP",
  usd: "USD",
  eur: "EUR",
  pound: "GBP",
  pounds: "GBP",
  "pounds sterling": "GBP",
  sterling: "GBP",
  euro: "EUR",
  euros: "EUR",
  dollar: "USD",
  dollars: "USD",
  "us dollars": "USD",
};
/** A currency named in a label rather than on the amount: "Salary (GBP): 38000 to 45000". */
const LABEL_CURRENCY = /\b(?<code>GBP|USD|EUR)\b(?![ \u00a0]?\d)/i;

const RANGE_SEP = /^[ \u00a0]*(?:-|–|\u2014|to|and)[ \u00a0]*$/i;
const BETWEEN = /\bbetween[ \u00a0]*$/i;
/** Words that open a range and belong in its span: "between £40,000 and £50,000", "from £40k to £50k". */
const RANGE_LEAD = /\b(?:between|from)[ \u00a0]*$/i;
const QUALIFIED = String.raw`(?:[ \u00a0](?:salary|pay|rate|base|of))*[ \u00a0]*$`;
const MAX_ONLY = new RegExp(String.raw`\b(?:up[ \u00a0]?to|max(?:imum)?|capped[ \u00a0]at|no[ \u00a0]more[ \u00a0]than)${QUALIFIED}`, "i");
const MIN_ONLY = new RegExp(
  String.raw`\b(?:from|over|starting[ \u00a0](?:at|from)|starts?[ \u00a0]at|at[ \u00a0]least|min(?:imum)?|in[ \u00a0]excess[ \u00a0]of|upwards[ \u00a0]of|more[ \u00a0]than|no[ \u00a0]less[ \u00a0]than)${QUALIFIED}`,
  "i",
);

const SALARY_WORD =
  /\b(?:salary|salaries|salaire|gehalt|salario|pay|paying|paid|compensation|comp|base|OTE|package|remuneration|rate|wage|wages|earn|earnings|range|band)\b/gi;
/** Salary words that cannot describe anything else; "range" and "rate" can ("a first cheque range of"). */
const STRONG_SALARY_WORD = /\b(?:salary|salaries|salaire|gehalt|salario|pay|paying|paid|compensation|OTE|remuneration|wage|wages|earn|earnings)\b/gi;
/** Words that, when they come after the last strong salary word before an amount, mean it is not pay. */
const NOT_PAY_BEFORE =
  /\b(?:raised|raise|raising|funding|funded|round|rounds|investment|investments|invested|invests?|investing|investors?|cheques?|checks?|tickets?|funds?|vehicle|valuation|valued|revenue|turnover|ARR|MRR|GMV|grant|budget|allowance|stipend|bonus|bonuses|worth|prize|award|savings?|saved|fees?|price|pricing|costs?|spend|spent|pension|contribution|referral|relocation|voucher|credits?|generated|processed|transactions?|loans?|sales)\b/gi;
const NOT_PAY_AFTER = new RegExp(
  String.raw`^[ \u00a0]*(?:(?:annual|yearly|monthly|personal|learning|training|development|L&D|home|office|wellness|wellbeing|health|equipment|tech|travel|relocation|sign-on|joining|referral|performance|remote|working|work|setup|seed|pre-seed|series [a-e]|first|initial|follow-on|average|typical|total|gross|net)[ \u00a0]+){0,3}` +
    String.raw`(?:users|customers|clients|employees|people|members|patients|downloads|businesses|companies|subscribers|budget|allowance|stipend|bonus|voucher|credits?|grant|funding|investment|investments|round|rounds|cheques?|checks?|tickets?|fund|funds|vehicle|revenue|ARR|MRR|GMV|valuation|raise|in (?:funding|revenue|sales|investment|ARR))\b`,
  "i",
);

const PERIOD_WORDS = [
  String.raw`(?<year>per[ \u00a0]annum|p\.[ \u00a0]?a\.?|pa\b|annually|a[ \u00a0]year\b|per[ \u00a0]year|/[ \u00a0]?(?:year|yr|annum)\b|yearly)`,
  String.raw`(?<month>per[ \u00a0](?:calendar[ \u00a0])?month|a[ \u00a0]month\b|/[ \u00a0]?(?:month|mo|mth)\b|pcm\b|monthly)`,
  String.raw`(?<day>per[ \u00a0]day|a[ \u00a0]day\b|/[ \u00a0]?day\b|daily\b|day[ \u00a0]rate|p/d\b|pd\b)`,
  String.raw`(?<hour>per[ \u00a0]hour|an[ \u00a0]hour\b|/[ \u00a0]?(?:hour|hr|h)\b|hourly\b|p/h\b|ph\b)`,
].join("|");
/**
 * A period directly after the amount, allowing only a few salary words in between
 * ("£60,000 base salary per annum"), so "£45,000 and a day off" is not a day rate.
 */
const PERIOD = new RegExp(
  String.raw`^[\s,()]*(?:(?:base|basic|gross|salary|fixed|total|OTE|inclusive|brutto)[\s,()]+)*(?:${PERIOD_WORDS})`,
  "i",
);
const PERIOD_BEFORE = /\b(?:(?<day>day|daily)[ \u00a0]rate|(?<hour>hourly)(?:[ \u00a0]rate)?|(?<month>monthly)|(?<year>annual|per[ \u00a0]annum))\b/i;

/**
 * Compensation words right after an amount: "£65,000 base salary", "£28,000 basic",
 * "£70k plus share options", "$90,000 + bonus", "55k DOE", "£50k depending on experience".
 */
const COMP_AFTER =
  /^[ \u00a0,()]*(?:(?:(?:base|basic|gross|fixed|total)[ \u00a0]+)?(?:salary|pay|OTE|package|wage|compensation|remuneration)\b|(?:base|basic)\b|(?:\+|plus|with|and)[ \u00a0]+(?:(?:generous|meaningful|a|an|some)[ \u00a0]+)?(?:equity|share[ \u00a0]options|stock[ \u00a0]options|options|EMI|RSUs?|bonus|benefits|commission|OTE)\b|DOE\b|D\.O\.E\b|dep(?:ending|endent)[ \u00a0]on[ \u00a0](?:skills[ \u00a0]and[ \u00a0])?experience\b|negotiable\b)/i;
/** On-target earnings named right before ("OTE £70k", "OTE of £70,000") or right after ("£70k OTE"). */
const OTE_BEFORE = /\b(?:OTE|on[- \u00a0]target(?:[ \u00a0]earnings?)?)(?:[ \u00a0]+(?:of|is|at|around|up[ \u00a0]to))?[ \u00a0:]*$/i;
const OTE_AFTER = /^[ \u00a0,()]*(?:OTE|on[- \u00a0]target)\b/i;
/**
 * A heading line that labels the amount on the next line: "Salary", "Compensation:", "Day rate",
 * "Salary range (GBP)". Only salary words, with at least one that cannot mean anything else.
 */
const HEADING_WORD = String.raw`(?:the|our|base|basic|annual|salary|pay|compensation|remuneration|package|range|band|rate|day|hourly|OTE|and|&|benefits|currency|GBP|USD|EUR)`;
// Words must be separated, so each heading reads only one way and the match cannot backtrack badly.
const PAY_HEADING = new RegExp(String.raw`^[ \u00a0#*\-•]*${HEADING_WORD}(?:[ \u00a0/,()]+${HEADING_WORD})*[ \u00a0():]*$`, "i");
const PAY_HEADING_STRONG = /\b(?:salary|pay|compensation|remuneration|package|rate|OTE|band)\b/i;
/** Around an amount that stands alone in its line or sentence: a bullet before it, closing punctuation after. */
const ALONE_BEFORE = /^[ \u00a0\-*•·]*$/;
const ALONE_AFTER = /^[ \u00a0.,;!)]*$/;
/** How far to look back from an amount for its line start, a heading or investment wording. */
const LINE_WINDOW = 120;
/** Wording that only a job posting uses; a deal or partnership announcement has none of it. */
const POSTING =
  /\b(?:the role|this role|the job|this job|the position|this position|you will|you'll|you would|you have|we are hiring|we're hiring|is hiring|are hiring|we are looking for|we're looking for|apply|applicants?|candidates?|reports? (?:in)?to (?:the|our)|job description)\b/i;
/** A role paid on commission alone: any amounts are earnings examples, not pay. */
const COMMISSION_ONLY = /\b(?:commission[- ]only|no (?:basic|base|fixed) (?:salary|pay|wage))\b/i;

interface Token {
  hit: Hit;
  value: number;
  k: boolean;
  big: boolean;
  currency: string | null;
}

interface Candidate {
  start: number;
  end: number;
  min: number | null;
  max: number | null;
  currency: string | null;
  period: PayPeriod | null;
  rank: number;
  /** On-target earnings rather than base pay. */
  ote: boolean;
}

function toToken(hit: Hit): Token | null {
  const n = parseAmount(hit.groups.num ?? "");
  if (n === null) return null;
  const cur = (hit.groups.pre ?? hit.groups.post ?? "").trim().replace(/[ \u00a0]+/g, " ").toLowerCase();
  const k = hit.groups.k !== undefined;
  return { hit, value: k ? n * 1000 : n, k, big: hit.groups.big !== undefined, currency: CURRENCY[cur] ?? null };
}

/** Range bounds for two tokens, or null when they do not read as one range. */
function rangeBounds(a: Token, b: Token): [number, number] | null {
  let lo = a.value;
  const hi = b.value;
  // "GBP 55-65k" and "£55-65,000": the thousands marker sits on the upper bound only.
  if (lo < 1000 && !a.k && (b.k || hi >= 10_000) && lo * 1000 <= hi) lo *= 1000;
  return lo <= hi && hi <= lo * 5 ? [lo, hi] : null;
}

/** Joins adjacent tokens into ranges when the text between them is a range separator. */
function group(text: string, tokens: Token[]): Token[][] {
  const out: Token[][] = [];
  for (let i = 0; i < tokens.length; i++) {
    const a = tokens[i] as Token;
    const b = tokens[i + 1];
    if (b && rangeBounds(a, b)) {
      const between = text.slice(a.hit.end, b.hit.start);
      const isAnd = /and/i.test(between);
      if (RANGE_SEP.test(between) && (!isAnd || BETWEEN.test(before(text, a.hit.start, 20)))) {
        out.push([a, b]);
        i++;
        continue;
      }
    }
    out.push([a]);
  }
  return out;
}

function lastIndex(re: RegExp, s: string): number {
  let at = -1;
  for (const m of s.matchAll(re)) at = m.index;
  return at;
}

function periodOf(groups: Record<string, string | undefined> | undefined): PayPeriod | null {
  if (!groups) return null;
  for (const p of ["year", "month", "day", "hour"] as const) if (groups[p] !== undefined) return p;
  return null;
}

/**
 * Start of the line holding text[start], or null when it is more than LINE_WINDOW characters back:
 * a heading above a long line of prose does not label it, and the bound keeps one huge line linear.
 */
function lineStartOf(text: string, start: number): number | null {
  const head = text.slice(Math.max(0, start - LINE_WINDOW), start);
  const nl = head.lastIndexOf("\n");
  if (nl === -1) return start <= LINE_WINDOW ? 0 : null;
  return start - head.length + nl + 1;
}

/** The pay heading on the line above lineStart, skipping one blank line ("Salary\n\n£45k"), or null. */
function headingAbove(text: string, lineStart: number): string | null {
  if (lineStart === 0) return null;
  const from = Math.max(0, lineStart - LINE_WINDOW);
  const lines = text.slice(from, lineStart - 1).split("\n");
  let i = lines.length - 1;
  if ((lines[i] ?? "").trim() === "" && i > 0) i--;
  // The first line in the window may be the tail of a longer line, which is prose, not a heading.
  if (i === 0 && from > 0 && text[from - 1] !== "\n") return null;
  const line = (lines[i] ?? "").trim();
  return line !== "" && PAY_HEADING.test(line) && PAY_HEADING_STRONG.test(line) ? line : null;
}

function toCandidate(text: string, group: Token[], posting: boolean): Candidate | null {
  const first = group[0] as Token;
  const last = group[group.length - 1] as Token;
  if (group.some((t) => t.big)) return null;
  const pre = before(text, first.hit.start, 60);
  const salaryAt = lastIndex(SALARY_WORD, pre);
  if (lastIndex(NOT_PAY_BEFORE, pre) > lastIndex(STRONG_SALARY_WORD, pre)) return null;
  if (NOT_PAY_AFTER.test(text.slice(last.hit.end, last.hit.end + 50))) return null;

  const [lo, hi] = group.length === 2 ? (rangeBounds(first, last) as [number, number]) : [first.value, first.value];
  let start = first.hit.start;
  let end = last.hit.end;
  let min: number | null = lo;
  let max: number | null = hi;
  if (group.length === 1) {
    const upTo = MAX_ONLY.exec(pre);
    const from = upTo ? null : MIN_ONLY.exec(pre);
    if (upTo) min = null;
    if (from) max = null;
    const q = upTo ?? from;
    if (q) start -= pre.length - q.index;
    if (text[end] === "+") {
      max = null;
      end += 1;
    }
  } else {
    const lead = RANGE_LEAD.exec(pre);
    if (lead) start -= pre.length - lead.index;
  }

  const tail = after(text, end, 40);
  const compAfter = COMP_AFTER.test(tail);
  const lineStart = lineStartOf(text, start);
  const heading = lineStart === null ? null : headingAbove(text, lineStart);
  const labelled = salaryAt >= 0 || heading !== null;
  const label = `${salaryAt >= 0 ? pre.slice(salaryAt) : ""}\n${heading ?? ""}`;
  const currency = group.map((t) => t.currency).find((c) => c !== null) ?? CURRENCY[LABEL_CURRENCY.exec(label)?.groups?.code?.toLowerCase() ?? ""] ?? null;
  const hasK = group.some((t) => t.k);
  if (currency === null && !((labelled || compAfter) && (hasK || hi >= 10_000))) return null;

  const near = PERIOD.exec(tail);
  let period = periodOf(near?.groups);
  const periodBefore = PERIOD_BEFORE.exec(before(text, start, 30)) ?? (heading === null ? null : PERIOD_BEFORE.exec(heading));
  if (near) end += near[0].length;
  // A figure that is a whole line or sentence on its own, such as "38000 to 45000 GBP" under a role
  // summary, reads as pay when it carries a currency and a range, a period or "up to"/"from",
  // unless the text just before it is about investment ("Ticket size" on the line above).
  const context = text.slice(Math.max(0, start - LINE_WINDOW), start);
  const alone =
    currency !== null &&
    (group.length === 2 || near !== null || min === null || max === null) &&
    ALONE_BEFORE.test(before(text, start, LINE_WINDOW)) &&
    ALONE_AFTER.test(after(text, end, LINE_WINDOW)) &&
    lastIndex(NOT_PAY_BEFORE, context) <= lastIndex(STRONG_SALARY_WORD, context);
  const comp = labelled || near !== null || periodBefore !== null || compAfter || alone;
  if (!comp && !posting) return null;
  if (!period) period = periodOf(periodBefore?.groups);
  const top = Math.max(min ?? 0, max ?? 0);
  if (!period && top >= 10_000) period = "year";
  if (!period && !labelled) return null;

  const ote = OTE_BEFORE.test(pre) || OTE_AFTER.test(tail);
  const rank = (labelled ? 3 : 0) + (near ? 2 : 0) + (group.length === 2 ? 1 : 0) + (currency ? 1 : 0) - (ote ? 10 : 0);
  return { start, end, min, max, currency, period, rank, ote };
}

/**
 * When base pay won over an OTE figure close by on the same line, the evidence span grows to
 * take in both, so the snippet shows the OTE as well ("OTE £70k (base £45k)").
 */
function withNearbyOte(text: string, best: Candidate, all: Candidate[]): { start: number; end: number } {
  let span = { start: best.start, end: best.end };
  if (best.ote) return span;
  let gap = Infinity;
  for (const c of all) {
    if (!c.ote) continue;
    const start = Math.min(best.start, c.start);
    const end = Math.max(best.end, c.end);
    const d = end - start;
    if (d < gap && d <= MAX_EVIDENCE && !text.slice(start, end).includes("\n")) {
      gap = d;
      span = { start, end };
    }
  }
  return span;
}

const round2 = (n: number | null): number | null => (n === null ? null : Math.round(n * 100) / 100);

export function extractPay(text: string): Pay | null {
  const tokens = hits(AMOUNT, text)
    .map(toToken)
    .filter((t): t is Token => t !== null);
  if (COMMISSION_ONLY.test(text)) return null;
  const posting = POSTING.test(text);
  const all: Candidate[] = [];
  let best: Candidate | null = null;
  for (const g of group(text, tokens)) {
    const c = toCandidate(text, g, posting);
    if (!c) continue;
    all.push(c);
    if (!best || c.rank > best.rank) best = c;
  }
  if (!best) return null;
  const span = withNearbyOte(text, best, all);
  return {
    min: round2(best.min),
    max: round2(best.max),
    currency: best.currency,
    period: best.period,
    evidence: snippet(text, span.start, span.end),
  };
}
