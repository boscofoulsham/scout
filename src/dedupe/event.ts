// Event fingerprints for news-like leads (investor and partner pipelines). There a lead is an
// organisation plus the news that made it interesting, so the same funding round or partnership
// reported under three different headlines is one lead, while another event at the same
// organisation (a different round, an office opening) is a lead of its own. Pure functions.

import type { Lead } from "../types.ts";
import { foldForMatch } from "../util/text.ts";
import { companyKey } from "./keys.ts";

/** What one news item says happened, reduced to comparable tokens. */
export interface EventFingerprint {
  /**
   * For funding headlines only: money amounts in the headline, or in the first sentence when the
   * headline has none ("gbp:2000000").
   */
  amounts: Set<string>;
  /** For funding headlines only: funding rounds, chosen the same way ("seed", "pre-seed", "series-a"). */
  rounds: Set<string>;
  /** Other organisations, people and places named in the headline (first word of each name). */
  headlineNames: Set<string>;
  /** The same for the headline and the first sentence together. */
  entities: Set<string>;
  /** Every token above plus the content words of the headline and first sentence, prefixed by kind. */
  tokens: Set<string>;
}

/** Fewer shared tokens than this is never enough to call two items one event. */
export const MIN_SHARED_TOKENS = 2;
/** Without a shared amount, round or name, the overlap coefficient must reach this. */
export const MIN_TOKEN_OVERLAP = 0.5;

// Text from sources is untrusted and can be long; no more than this is scanned per field.
const MAX_TEXT = 2_000;

const MULTIPLIERS: Record<string, number> = {
  k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9,
};
const CURRENCY: Record<string, string> = { "£": "gbp", $: "usd", "€": "eur", gbp: "gbp", usd: "usd", eur: "eur" };
const NUM = String.raw`(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)`;
const UNIT = String.raw`(?:\s?(million|billion|thousand|mn|bn|k|m|b))?`;
/** "£2m", "£2 million", "$750k", "2,000,000 GBP", "EUR 3m". */
const MONEY = new RegExp(
  String.raw`([£$€])\s?${NUM}${UNIT}(?![a-z])|\b${NUM}${UNIT}\s?(gbp|usd|eur)\b|\b(gbp|usd|eur)\s?${NUM}${UNIT}(?![a-z])`,
  "gi",
);
const ROUND = /\b(pre ?seed|seed|series [a-h])\b/g;

/** Words that carry no information about which event an item reports. */
const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "of", "in", "on", "at", "for", "to", "with", "by", "from", "as",
  "into", "across", "over", "after", "about", "up", "out", "via", "per", "its", "it", "their", "this",
  "that", "these", "those", "is", "are", "was", "were", "be", "been", "has", "have", "had", "will",
  "can", "now", "all", "also", "more", "than", "which", "while", "who", "what", "why", "how", "we",
  "our", "you", "your", "they", "he", "she", "his", "her", "them", "not", "no", "co", "s", "so",
  "announce", "announces", "announced", "announcement", "says", "said", "today", "week", "news",
  "update", "new", "delighted", "pleased", "proud", "simple", "first", "based",
  // Generic nouns: "a smoothie brand" and "a payroll provider" are told apart by the other word.
  "brand", "provider", "company", "firm", "business", "startup", "start", "platform", "chain",
  "deal", "round", "organisation", "organization", "team",
]);

/** Different verbs for one kind of event, folded to one token so headlines can agree. */
const EVENT_WORDS = new Map<string, string>();
const eventKinds: Record<string, string[]> = {
  partner: ["partner", "partners", "partnered", "partnering", "partnership", "partnerships"],
  funding: [
    "lead", "leads", "led", "colead", "coleads", "back", "backs", "backed", "backing", "invest", "invests",
    "invested", "investment", "raise", "raises", "raised", "funding", "funded",
  ],
  launch: ["launch", "launches", "launched", "launching", "unveil", "unveils", "unveiled"],
  open: ["open", "opens", "opened", "opening"],
  hire: ["hire", "hires", "hired", "appoint", "appoints", "appointed"],
  acquire: ["acquire", "acquires", "acquired", "acquisition", "buys", "bought"],
  expand: ["expand", "expands", "expanded", "expansion"],
};
for (const [kind, words] of Object.entries(eventKinds)) for (const w of words) EVENT_WORDS.set(w, `event:${kind}`);
const FUNDING_EVENT = "event:funding";
/** Multi-word ways of saying "partners with". */
const PARTNER_PHRASES = /\b(?:teams? up|teamed up|teaming up|joins? forces|joined forces|tie up)\b/g;

/** Capitalised words that are titles, months and the like rather than names. */
const GENERIC_CAPS = new Set([
  "ceo", "cto", "coo", "cfo", "cmo", "chief", "founder", "cofounder", "partner", "md", "vp", "api", "ai",
  "saas", "hr", "ii", "iii", "iv", "mr", "mrs", "ms", "dr", "fund", "series", "seed",
  "january", "february", "march", "april", "may", "june", "july", "august", "september", "october",
  "november", "december", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
]);
/** Places too broad to tell two events at one organisation apart. */
const BROAD_PLACES = new Set([
  "uk", "gb", "britain", "british", "great", "united", "kingdom", "england", "english", "europe",
  "european", "eu", "emea", "us", "usa", "america", "american", "states", "global", "worldwide",
  "international",
]);

/** "Lindenmed's" -> "Lindenmed", "founders'" -> "founders". */
function stripPossessive(s: string): string {
  return s.replace(/(\p{L})['\u2019]s\b/gu, "$1").replace(/(\p{L}s)['\u2019]/gu, "$1");
}

/** Plural and simple verb "s" removed so "perks" meets "perk" and "pharmacies" meets "pharmacy". */
function stem(w: string): string {
  if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length > 3 && w.endsWith("s") && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

/** Normalised money amounts in a text, as "<currency>:<whole units>". */
export function moneyAmounts(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.slice(0, MAX_TEXT).matchAll(MONEY)) {
    const cur = (m[1] ?? m[6] ?? m[7] ?? "").toLowerCase();
    const num = m[2] ?? m[4] ?? m[8] ?? "";
    const unit = (m[3] ?? m[5] ?? m[9] ?? "").toLowerCase();
    const value = Number(num.replace(/,/g, "")) * (MULTIPLIERS[unit] ?? 1);
    const currency = CURRENCY[cur];
    if (currency && Number.isFinite(value) && value > 0) out.add(`${currency}:${Math.round(value)}`);
  }
  return out;
}

/** Funding rounds named in a text: "pre-seed", "seed", "series-a" and so on. */
export function fundingRounds(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of foldForMatch(text.slice(0, MAX_TEXT)).matchAll(ROUND)) {
    out.add((m[1] ?? "").replace(/^pre ?seed$/, "pre-seed").replace(" ", "-"));
  }
  return out;
}

/**
 * The first sentence of a description. News puts the event there; the rest is mostly background
 * about the organisation that every item about it repeats, so it is not read for the event.
 */
export function firstSentence(text: string): string {
  const head = text.slice(0, MAX_TEXT).replace(/\s+/g, " ").trim();
  const m = /^(.+?[.!?])(?:\s+(?=[\p{Lu}\p{N}£$€"'])|$)/u.exec(head);
  return m?.[1] ?? head;
}

interface Word {
  raw: string;
  key: string;
  /** First word of its sentence (or headline), where a capital letter says nothing. */
  initial: boolean;
  /** Only spaces separate it from the previous word, so the two can be one name. */
  joined: boolean;
}

function words(sentence: string): Word[] {
  const text = stripPossessive(sentence);
  const out: Word[] = [];
  let end = 0;
  for (const m of text.matchAll(/[\p{L}\p{N}]+(?:[-'\u2019][\p{L}\p{N}]+)*/gu)) {
    const joined = /^\s*$/.test(text.slice(end, m.index));
    // Hyphenated words are read part by part: "Leeds-based", "co-led".
    for (const part of m[0].split("-")) {
      out.push({ raw: part, key: foldForMatch(part).replace(/ /g, ""), initial: out.length === 0, joined });
    }
    end = m.index + m[0].length;
  }
  return out;
}

const isCapitalised = (w: string): boolean => /^\p{Lu}/u.test(w);

interface Casing {
  /** Words written in lower case somewhere: common words, whatever a headline capitalises. */
  lower: Set<string>;
  /** Words capitalised away from the start of a sentence: names. */
  capsMid: Set<string>;
}

function casing(text: string): Casing {
  const lower = new Set<string>();
  const capsMid = new Set<string>();
  for (const sentence of text.slice(0, MAX_TEXT).split(/(?<=[.!?:])\s+/)) {
    for (const w of words(sentence)) {
      if (!isCapitalised(w.raw)) lower.add(w.key);
      else if (!w.initial) capsMid.add(w.key);
    }
  }
  return { lower, capsMid };
}

/** "Quillby Raises Seed Round Led By Larchmont": every longer word capitalised, so capitals say nothing. */
function isTitleCase(headline: string): boolean {
  const long = words(headline).filter((w) => !w.initial && w.key.length > 3 && !STOPWORDS.has(w.key));
  return long.length >= 2 && long.every((w) => isCapitalised(w.raw));
}

/** Folded words of the lead's own name, domain and location: present in every item about it. */
function ownWords(lead: Pick<Lead, "company" | "companyDomain" | "location">): Set<string> {
  const out = new Set<string>();
  for (const w of foldForMatch(stripPossessive(`${lead.company} ${lead.location ?? ""}`)).split(" ")) if (w) out.add(w);
  out.add(companyKey(lead.company));
  if (lead.companyDomain) out.add(companyKey(lead.company, lead.companyDomain));
  return out;
}

/**
 * Names in a sentence: capitalised words that are not the organisation's own, not titles, months,
 * event verbs or broad places, never written in lower case in the item, and, at the start of a
 * sentence or anywhere in a title-case headline, capitalised mid-sentence somewhere else too.
 * A name of several capitalised words is keyed by its first word.
 */
function entitiesIn(sentence: string, own: Set<string>, seen: Casing, capsCarryNoWeight: boolean): Set<string> {
  const out = new Set<string>();
  let inName = false;
  // Amounts go first so a currency code ("2,000,000 GBP") is not read as a name.
  for (const w of words(sentence.replace(MONEY, " "))) {
    const capitalised = isCapitalised(w.raw);
    // Later words of a name ("Calder Fertility Labs", "Larchmont Ventures") belong to it.
    if (inName && capitalised && w.joined) continue;
    const isOwn = own.has(w.key);
    const isName =
      capitalised &&
      !isOwn &&
      w.key.length > 1 &&
      !/^\d/.test(w.key) &&
      !STOPWORDS.has(w.key) &&
      !GENERIC_CAPS.has(w.key) &&
      !BROAD_PLACES.has(w.key) &&
      !EVENT_WORDS.has(w.key) &&
      !seen.lower.has(w.key) &&
      (!(w.initial || capsCarryNoWeight) || seen.capsMid.has(w.key));
    if (isName) out.add(w.key);
    inName = isName || (capitalised && isOwn);
  }
  return out;
}

/** Content words of a sentence, event verbs folded to one token per kind of event, plurals stemmed. */
function contentWords(sentence: string, skip: Set<string>): Set<string> {
  const out = new Set<string>();
  const text = foldForMatch(stripPossessive(sentence.replace(MONEY, " ")))
    .replace(PARTNER_PHRASES, " partner ")
    .replace(ROUND, " ");
  for (const w of text.split(" ")) {
    // Numbers are left out: "140 employees" and "30 sites" describe the organisation, not the event.
    if (!w || /^\d/.test(w) || STOPWORDS.has(w) || skip.has(w)) continue;
    out.add(EVENT_WORDS.get(w) ?? `w:${stem(w)}`);
  }
  return out;
}

const firstNonEmpty = (...sets: Set<string>[]): Set<string> => sets.find((s) => s.size > 0) ?? new Set();

export function eventFingerprint(lead: Pick<Lead, "title" | "description" | "company" | "companyDomain" | "location">): EventFingerprint {
  const lede = firstSentence(lead.description);
  const own = ownWords(lead);
  const inTitle = casing(lead.title);
  const inText = casing(lead.description);
  const titleCase = isTitleCase(lead.title);
  // A title-case headline capitalises everything, so only the description can vouch for a name.
  const seen: Casing = {
    lower: new Set([...inTitle.lower, ...inText.lower]),
    capsMid: titleCase ? inText.capsMid : new Set([...inTitle.capsMid, ...inText.capsMid]),
  };
  const headlineNames = entitiesIn(lead.title, own, seen, titleCase);
  const entities = new Set([...headlineNames, ...entitiesIn(lede, own, seen, false)]);
  // Name words are counted once, as names; place words of the organisation's own address not at all.
  const skip = new Set([...own, ...BROAD_PLACES, ...entities]);
  const headlineWords = contentWords(lead.title, skip);
  // Amounts and rounds identify the event when the headline is about funding. Elsewhere they are
  // background ("the series B company, which raised £5m last year") shared by every item about
  // the organisation, so they are not read.
  const funding = headlineWords.has(FUNDING_EVENT) || fundingRounds(lead.title).size > 0;
  const amounts = funding ? firstNonEmpty(moneyAmounts(lead.title), moneyAmounts(lede)) : new Set<string>();
  const rounds = funding ? firstNonEmpty(fundingRounds(lead.title), fundingRounds(lede)) : new Set<string>();
  const tokens = new Set<string>([
    ...[...amounts].map((a) => `money:${a}`),
    ...[...rounds].map((r) => `round:${r}`),
    ...[...entities].map((e) => `name:${e}`),
    ...headlineWords,
    ...contentWords(lede, skip),
  ]);
  return { amounts, rounds, headlineNames, entities, tokens };
}

const disjoint = (a: Set<string>, b: Set<string>): boolean => a.size > 0 && b.size > 0 && ![...a].some((x) => b.has(x));

/**
 * Same event when nothing contradicts it and the items agree enough:
 * - contradiction: both state amounts and none match, both name rounds and none match, or both
 *   name other parties (in the headlines, or anywhere read) and none match: a £1.2m pre-seed in one
 *   start-up is not a £2m seed in another, and an office in Dublin is not a partnership with a chain;
 * - agreement: at least MIN_SHARED_TOKENS shared tokens, and either one of them is an amount, round
 *   or name, or the overlap coefficient (shared / smaller set) reaches MIN_TOKEN_OVERLAP.
 * The caller checks that both items are about the same organisation.
 */
export function sameEvent(a: EventFingerprint, b: EventFingerprint): boolean {
  if (disjoint(a.amounts, b.amounts) || disjoint(a.rounds, b.rounds)) return false;
  if (disjoint(a.headlineNames, b.headlineNames) || disjoint(a.entities, b.entities)) return false;
  const shared = [...a.tokens].filter((t) => b.tokens.has(t));
  if (shared.length < MIN_SHARED_TOKENS) return false;
  if (shared.some((t) => /^(money|round|name):/.test(t))) return true;
  return shared.length / Math.min(a.tokens.size, b.tokens.size) >= MIN_TOKEN_OVERLAP;
}
