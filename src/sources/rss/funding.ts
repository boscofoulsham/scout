// Funding-news headlines to Signals. Headlines are free text, so the parser is deliberately strict:
// it wants a funding verb, then an amount with a currency or a named round, and it rejects
// look-alikes ("raises prices", "lands a 5m contract", "seeks to raise"). A miss costs one
// signal; a false hit puts a wrong company in front of a human.
import { createHash } from "node:crypto";
import type { RawItem, RunContext, Signal, SourceResult } from "../../types.ts";
import { clip, escapeRegExp, htmlToText, tidy } from "../../util/text.ts";
import { loadFeed } from "./load.ts";

export interface FundingHeadline {
  company: string;
  round?: string;
  amount?: number;
  currency?: string;
  leadInvestor?: string;
}

const CURRENCY: Record<string, string> = {
  "£": "GBP",
  "€": "EUR",
  $: "USD",
  "us$": "USD",
  gbp: "GBP",
  eur: "EUR",
  usd: "USD",
  pound: "GBP",
  pounds: "GBP",
  euro: "EUR",
  euros: "EUR",
  dollar: "USD",
  dollars: "USD",
};

const MULTIPLIER: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  mn: 1e6,
  million: 1e6,
  b: 1e9,
  bn: 1e9,
  billion: 1e9,
};

const MIN_AMOUNT = 1_000;
const MAX_AMOUNT = 1e12;

const NUMBER = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`;
const UNIT = String.raw`(billion|million|thousand|bn|mn|m|k|b)(?![A-Za-z])`;
// "£4m", "$12M", "USD 5 million", "4m GBP", "2.5 million euros". A letter before "$" (A$, C$) is
// another currency, so it is not matched at all rather than read as dollars.
const AMOUNT_RE = new RegExp(
  String.raw`(?:(US\$|(?<![A-Za-z])[£€$]|\b(?:GBP|EUR|USD)\b)\s?${NUMBER}(?:\s?${UNIT})?|${NUMBER}\s?${UNIT}\s?(GBP|EUR|USD|euros?|pounds?|dollars?)\b)`,
  "iy",
);

const FILLER_RE =
  /(?:(?:a|an|its|new|fresh|extra|additional|further|another|first|oversubscribed|undisclosed|over|nearly|almost|around|about|approximately|more than|up to|c\.)\s+)*/iy;

const ROUND_TOKEN = String.raw`(pre[- ]?seed|seed(?=$|[,.;:!|)\-–]|\s+(?:round|funding|financing|investment|capital|extension|stage|led|from|to|for|in|with|and|of|as)\b|\s+[-–|])|series[ -]?[a-h](?![A-Za-z])|growth(?=\s+(?:round|funding|capital|equity|investment|financing)\b))`;
const ROUND_AT_RE = new RegExp(
  String.raw`\s*(?:(?:in|of)\s+)?(?:(?:a|an|its|new|first|oversubscribed|undisclosed|fresh|extended|extra)\s+)*${ROUND_TOKEN}`,
  "iy",
);
const ROUND_IN_TEXT_RE = new RegExp(`${ROUND_TOKEN}\\s+(?:round|funding|financing|investment)\\b`, "i");
const NOUN_AT_RE = /\s*(?:(?:funding|investment|financing)\s+)?(?:round|funding|investment|financing)\b/iy;

const VERB_RE =
  /\b(raises|raised|secures|secured|lands|landed|bags|bagged|closes|closed|nabs|nabbed|banks|banked|announces|announced|receives|received|gets)\b/gi;
const STRONG_VERBS = new Set(["raises", "raised", "secures", "secured"]);

const LEAD_VERB_RE = /\b(?:leads|co-leads|led|co-led)\b/i;
const LED_BY_RE =
  /\b(?:co-)?led\s+by\s+([^,.;:!|()]+?)(?=\s+(?:and|with|to|for|in|as|at|on|after|alongside|plus)\s|\s*[,.;:!|()]|\s+[-–]\s|$)/i;

// What may follow the amount when it is not a round: a fine, a contract, a bill.
const NOT_FUNDING_NEXT =
  /^\s*(?:\w+\s+){0,2}?(?:contracts?|orders?|tenders?|framework|fines?|penalty|penalties|settlement|damages|bill|payout|compensation|refunds?|prizes?|sales?|revenues?|turnover|loss(?:es)?|deficit|bids?|deals?)\b/i;
const FUNDING_WORD = /\b(?:funding|investment|financing|equity|debt|round)\b/i;
const WEAK_VERB_CONTEXT =
  /^\s*(?:$|[,.;:!|\-–]|(?:in|led|from|to|for|as|after|with|round|funding|investment|financing|capital|equity|debt)\b)/i;
const CHARITY = /\b(?:charity|charities|donations?|fundraiser|sponsored (?:walk|run|swim))\b/i;

const LABEL_RE = /^(?:exclusive|breaking|funding|funding news|update|news|analysis|just in|deal|deals|investment)\s*[:|\-–]\s*/i;
const DESCRIPTOR_RE = /^(?:[\w-]+\s+){0,3}?(?:startup|start-up|scaleup|scale-up|firm|company)\s+(?=[A-Z0-9])/;
const AUX_WORDS = new Set([
  "has", "have", "had", "just", "also", "now", "today", "officially", "announces", "announced", "announce",
  "confirms", "confirmed", "reveals", "revealed", "says", "said", "it", "they", "that", "is", "are", "been",
  "successfully", "proudly", "finally", "quietly",
]);
const SUBJECT_BLOCKERS = /\b(?:after|amid|despite|following|because|while|but|layoffs?|lays|cuts|acquires?|acquired|acquisition|takeover|buys|bought)\b/i;
const SUBJECT_LAST_BLOCKERS = new Set([
  "to", "will", "would", "could", "may", "might", "should", "not", "never", "fails", "failed", "failing",
  "unable", "seeks", "plans", "hopes", "aims", "wants", "needs", "tries", "trying",
]);

interface Amount {
  amount: number;
  currency: string;
  end: number;
}

function readAmount(text: string, pos: number): Amount | null {
  AMOUNT_RE.lastIndex = pos;
  const m = AMOUNT_RE.exec(text);
  if (!m) return null;
  const symbol = m[1] ?? m[6];
  const digits = m[2] ?? m[4];
  const unit = m[3] ?? m[5];
  const currency = symbol ? CURRENCY[symbol.toLowerCase()] : undefined;
  if (!digits || !currency) return null;
  const value = Math.round(parseFloat(digits.replace(/,/g, "")) * (unit ? (MULTIPLIER[unit.toLowerCase()] ?? 1) : 1));
  if (!(value >= MIN_AMOUNT && value <= MAX_AMOUNT)) return null;
  return { amount: value, currency, end: AMOUNT_RE.lastIndex };
}

function skipFillers(text: string, pos: number): number {
  const ws = /\s*/y;
  ws.lastIndex = pos;
  ws.exec(text);
  FILLER_RE.lastIndex = ws.lastIndex;
  FILLER_RE.exec(text);
  return FILLER_RE.lastIndex;
}

function normaliseRound(token: string): string {
  const t = token.toLowerCase();
  if (t.startsWith("pre")) return "pre-seed";
  if (t.startsWith("series")) return `series-${t.slice(-1)}`;
  return t;
}

function readRound(text: string, pos: number): { round: string; end: number } | null {
  ROUND_AT_RE.lastIndex = pos;
  const m = ROUND_AT_RE.exec(text);
  return m?.[1] ? { round: normaliseRound(m[1]), end: ROUND_AT_RE.lastIndex } : null;
}

function readLeadInvestor(text: string): string | undefined {
  const raw = LED_BY_RE.exec(text)?.[1];
  return raw ? validName(raw.replace(/^the\s+/i, "")) : undefined;
}

function validName(raw: string): string | undefined {
  const name = tidy(raw).replace(/^["'“‘]+|["'”’]+$/g, "").trim();
  const words = name.split(/\s+/).length;
  return name.length >= 1 && name.length <= 80 && words <= 8 && /\p{L}/u.test(name) ? name : undefined;
}

/** Turns the text before a verb into a company name, or undefined when it is not a plausible one. */
function companyFromSubject(subject: string): string | undefined {
  if (SUBJECT_BLOCKERS.test(subject)) return undefined;
  const lastWord = subject.trim().split(/\s+/).pop()?.toLowerCase().replace(/[^a-z]/g, "") ?? "";
  if (SUBJECT_LAST_BLOCKERS.has(lastWord)) return undefined;
  let s = subject.replace(LABEL_RE, "").replace(/^[\w.]+-based\s+/i, "");
  // "X, the fintech startup, has raised": the name ends at the first comma.
  const comma = s.indexOf(",");
  if (comma >= 0) s = s.slice(0, comma);
  s = s.replace(DESCRIPTOR_RE, "").trim();
  const words = s.split(/\s+/);
  while (words.length > 1 && AUX_WORDS.has((words[words.length - 1] ?? "").toLowerCase())) words.pop();
  return validName(words.join(" "));
}

/** The company in "Y leads £3m round in X": the text after "in", cut at the first clause break. */
function companyFromTail(tail: string): string | undefined {
  const cut = tail.split(/,|\s[-–|]\s|\s+(?:as|to|with|after|amid|and|which|that)\s/i)[0] ?? "";
  return validName(cut);
}

function matchLeadsRound(title: string): FundingHeadline | null {
  const lead = LEAD_VERB_RE.exec(title);
  if (!lead) return null;
  const investor = companyFromSubject(title.slice(0, lead.index));
  const amt = readAmount(title, skipFillers(title, lead.index + lead[0].length));
  if (!investor || !amt) return null;
  let pos = amt.end;
  const round = readRound(title, pos);
  if (round) pos = round.end;
  NOUN_AT_RE.lastIndex = pos;
  if (NOUN_AT_RE.test(title)) pos = NOUN_AT_RE.lastIndex;
  const link = /\s+(?:in|into|for)\s+/iy;
  link.lastIndex = pos;
  if (!link.test(title)) return null;
  const company = companyFromTail(title.slice(link.lastIndex));
  if (!company) return null;
  return {
    company,
    ...(round ? { round: round.round } : {}),
    amount: amt.amount,
    currency: amt.currency,
    leadInvestor: investor,
  };
}

function matchRaisedBy(title: string): FundingHeadline | null {
  for (const m of title.matchAll(VERB_RE)) {
    const verb = (m[1] ?? "").toLowerCase();
    const afterVerb = skipFillers(title, m.index + m[0].length);
    const amt = readAmount(title, afterVerb);
    const afterAmount = amt ? amt.end : afterVerb;
    const round = readRound(title, afterAmount);
    if (!amt && !round) continue;
    const rest = title.slice(round ? round.end : afterAmount);
    if (NOT_FUNDING_NEXT.test(rest) && !FUNDING_WORD.test(rest.slice(0, 40))) continue;
    if (!STRONG_VERBS.has(verb) && !round && !WEAK_VERB_CONTEXT.test(rest)) continue;
    const company = companyFromSubject(title.slice(0, m.index));
    if (!company) continue;
    const leadInvestor = readLeadInvestor(rest);
    return {
      company,
      ...(round ? { round: round.round } : {}),
      ...(amt ? { amount: amt.amount, currency: amt.currency } : {}),
      ...(leadInvestor ? { leadInvestor } : {}),
    };
  }
  return null;
}

function amountFromSummary(summary: string): Amount | null {
  const anchor = /\b(?:raised|raises|secured|secures|closed|closes|investment of|funding of|round of|financing of)\b/gi;
  for (const m of summary.matchAll(anchor)) {
    const amt = readAmount(summary, skipFillers(summary, m.index + m[0].length));
    if (amt) return amt;
  }
  return null;
}

/** Pure: "Acme raises £4m seed led by Example Ventures" -> { company: "Acme", round: "seed", amount: 4000000, currency: "GBP", leadInvestor: "Example Ventures" }. Null when it is not a funding headline. */
export function parseFundingHeadline(title: string, summary?: string): FundingHeadline | null {
  const headline = tidy(title);
  if (!headline || headline.length > 300 || CHARITY.test(headline)) return null;
  const found = matchRaisedBy(headline) ?? matchLeadsRound(headline);
  if (!found) return null;
  // The summary only fills gaps; it never overrides what the headline says.
  const text = summary ? tidy(summary) : "";
  if (text) {
    if (!found.round) {
      const m = ROUND_IN_TEXT_RE.exec(text);
      if (m?.[1]) found.round = normaliseRound(m[1]);
    }
    if (found.amount === undefined) {
      const amt = amountFromSummary(text);
      if (amt) {
        found.amount = amt.amount;
        found.currency = amt.currency;
      }
    }
    if (!found.leadInvestor) {
      const investor = readLeadInvestor(text);
      if (investor) found.leadInvestor = investor;
    }
  }
  return found;
}

/** Best-effort organisation name from a news headline, for feeds whose entries are companies. */
export function organisationFromHeadline(title: string): string {
  const funding = parseFundingHeadline(title);
  if (funding) return funding.company;
  const named = /^(.{1,80}?)\s+is\s+hiring\b/i.exec(title)?.[1] ?? /^([^:]{1,80}):\s/.exec(title)?.[1];
  if (named) return named.trim();
  // Leading run of capitalised words: "Kestrel Health opens a new office" -> "Kestrel Health".
  const run: string[] = [];
  for (const token of title.trim().split(/\s+/)) {
    const clean = token.replace(/,$/, "");
    if (!/^[\p{Lu}\d&]/u.test(clean)) break;
    run.push(clean);
    if (clean !== token) break;
  }
  return run.length > 0 ? run.join(" ") : clip(title.trim(), 80);
}

function keywordMatcher(keywords: string[]): (text: string) => boolean {
  const res = keywords
    .map((k) => k.trim())
    .filter(Boolean)
    .map((k) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(k)}(?![\\p{L}\\p{N}])`, "iu"));
  return (text) => res.length === 0 || res.some((re) => re.test(text));
}

/** Fetches a news feed and returns funding Signals (no RawItems) published at or after since. */
export async function fetchFundingSignals(
  url: string,
  opts: { ctx: RunContext; sourceId: string; since: Date; keywords: string[]; emit?: "signals" | "investors" },
): Promise<SourceResult> {
  const { entries, warnings } = await loadFeed(url, opts);
  const items: RawItem[] = [];
  const matches = keywordMatcher(opts.keywords);
  const signals = new Map<string, Signal>();
  for (const entry of entries) {
    if (!entry.link) continue;
    const headline = tidy(htmlToText(entry.title));
    const summary = htmlToText(entry.summary);
    const funding = parseFundingHeadline(headline, summary);
    if (!funding || !matches(`${headline} ${summary}`.replace(/\s+/g, " "))) continue;
    const id = `funding-${createHash("sha256").update(entry.link).digest("hex").slice(0, 16)}`;
    if (opts.emit === "investors") {
      // Fundraising pipelines track the investor who led the round, not the company that raised.
      if (!funding.leadInvestor) continue;
      items.push({
        sourceId: opts.sourceId,
        sourceType: "funding-rss",
        externalId: id,
        url: entry.link,
        title: headline,
        company: funding.leadInvestor,
        ...(summary ? { description: summary } : {}),
        ...(entry.published ? { postedAt: entry.published } : {}),
        fetchedAt: opts.ctx.now().toISOString(),
        extra: {
          startup: funding.company,
          ...(funding.round ? { round: funding.round } : {}),
          ...(funding.amount !== undefined ? { amount: funding.amount } : {}),
          ...(funding.currency ? { currency: funding.currency } : {}),
        },
      });
      continue;
    }
    signals.set(id, {
      id,
      kind: "funding",
      company: funding.company,
      headline,
      url: entry.link,
      sourceId: opts.sourceId,
      at: entry.published ?? opts.ctx.now().toISOString(),
      details: {
        ...(funding.round ? { round: funding.round } : {}),
        ...(funding.amount !== undefined ? { amount: funding.amount } : {}),
        ...(funding.currency ? { currency: funding.currency } : {}),
        ...(funding.leadInvestor ? { leadInvestor: funding.leadInvestor } : {}),
      },
    });
  }
  return { items, signals: [...signals.values()], warnings };
}
