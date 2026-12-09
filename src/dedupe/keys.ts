// Matching keys for dedupe: company key, title key, location bucket. Pure functions.

import { foldForMatch } from "../util/text.ts";

/** Second-level suffixes under which the registrable name is one label further left (kestrelhealth.co.uk -> kestrelhealth). */
const TWO_LEVEL_SUFFIXES = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "ltd.uk", "plc.uk", "me.uk",
  "com.au", "net.au", "org.au", "co.nz", "co.jp", "co.za", "co.in", "com.br", "com.mx", "com.sg",
]);

/** Trailing words that only state a company's legal form. */
const LEGAL_FORMS = new Set([
  "ltd", "limited", "plc", "inc", "incorporated", "llc", "gmbh", "ag", "corp", "corporation", "co", "bv",
  "sa", "sas", "ab", "oy",
]);

/**
 * Trailing words that do not tell two companies apart when matching. The investor words are here
 * because funds are written both ways ("Hollowfield" and "Hollowfield Ventures") while their domain
 * carries only the name; sector words such as "health" are not, since they often are the name.
 */
const DESCRIPTORS = new Set(["group", "technologies", "labs", "ventures", "capital", "partners", "vc"]);

function keyFromDomain(domain: string): string {
  const host = domain
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/[/?#:].*$/, "")
    .replace(/^www\./, "");
  const labels = host.split(".").filter(Boolean);
  if (labels.length < 2) return labels.join("").replace(/[^a-z0-9]/g, "");
  const lastTwo = labels.slice(-2).join(".");
  const name = TWO_LEVEL_SUFFIXES.has(lastTwo) && labels.length >= 3 ? labels[labels.length - 3] : labels[labels.length - 2];
  return (name ?? "").replace(/[^a-z0-9]/g, "");
}

/** Joins runs of single letters so "B.V." and "S.A.S." fold to "bv" and "sas". */
function joinInitials(words: string[]): string[] {
  const out: string[] = [];
  let run = "";
  for (const w of words) {
    if (w.length === 1) {
      run += w;
      continue;
    }
    if (run) out.push(run);
    run = "";
    out.push(w);
  }
  if (run) out.push(run);
  return out;
}

/**
 * The folded words of a company name, with trailing legal forms dropped while more words remain
 * ("Kestrel Health Ltd." -> kestrel, health). Descriptor words such as "Labs" or "Ventures" are
 * dropped too unless keepDescriptors is set: matching wants them gone, while a board slug guess
 * wants the name as the company writes it.
 */
export function companyNameWords(name: string, opts: { keepDescriptors?: boolean } = {}): string[] {
  const words = joinInitials(foldForMatch(name.replace(/&/g, " and ")).split(" ").filter(Boolean));
  const droppable = (w: string): boolean => LEGAL_FORMS.has(w) || (!opts.keepDescriptors && DESCRIPTORS.has(w));
  while (words.length > 1 && droppable(words[words.length - 1] ?? "")) words.pop();
  return words;
}

/**
 * Normalised company key. Prefers the registrable part of the domain without its TLD
 * (kestrelhealth.example -> kestrelhealth); otherwise the name's words without spaces
 * ("Kestrel Health Ltd." -> kestrelhealth).
 */
export function companyKey(name: string, domain?: string): string {
  if (domain?.trim()) {
    const fromDomain = keyFromDomain(domain);
    if (fromDomain) return fromDomain;
  }
  return companyNameWords(name).join("");
}

// Words that mark a title segment as a place or work arrangement rather than part of the role.
const PLACE_WORDS = new Set([
  "remote", "hybrid", "onsite", "on", "site", "office", "based", "or", "and", "first", "only",
  "uk", "gb", "united", "kingdom", "england", "scotland", "wales", "ireland", "europe", "emea", "eu",
  "us", "usa", "states", "worldwide", "anywhere", "global",
  "london", "manchester", "edinburgh", "glasgow", "bristol", "leeds", "birmingham", "cambridge", "oxford",
  "belfast", "cardiff", "dublin", "berlin", "munich", "hamburg", "paris", "amsterdam", "rotterdam",
  "lisbon", "madrid", "barcelona", "milan", "stockholm", "copenhagen", "oslo", "helsinki", "zurich",
  "geneva", "vienna", "prague", "warsaw", "new", "york", "san", "francisco", "boston", "toronto",
  "singapore", "sydney",
]);

/**
 * Drops the apostrophe of a possessive so "founder's", "founders'" and "founders" fold to one
 * token ("founders") rather than "founder s" against "founders".
 */
export function foldPossessives(s: string): string {
  return s.replace(/(\p{L})['\u2019](s\b)?/gu, (_m, letter: string, s2?: string) => `${letter}${s2 ?? ""}`);
}

/** Gender tags such as (m/f/d), (f/m/x), (h/f), (all genders), and a bare trailing m/w/d. */
const GENDER_TAG = /\(\s*[mfwdhx*](?:\s*\/\s*[mfwdhx*]){1,3}\s*\)|\(\s*(?:all genders|gn)\s*\)|\s[mfwdhx](?:\/[mfwdhx]){2,3}\s*$/gi;
const PAREN = /\(([^()]{1,60})\)/g;
/**
 * The last separator in a title and the segment after it: " - London", ", Remote", " | UK",
 * " in Berlin", " at Kestrel Health".
 */
const TRAILING_SEGMENT = /^(.*\S)(?:\s+[-–]\s+|\s*[|,:]\s*|\s+(?:in|at)\s+)([^|,:()]{1,60})$/i;
/** The first segment of a title and its separator: "Kestrel Health: ", "Kestrel Health - ", "Kestrel Health | ". */
const LEADING_SEGMENT = /^([^|,:()]{1,60}?)(?:\s+[-–]\s+|\s*[|:]\s*)(\S.*)$/;

function isPlace(segment: string, extra: ReadonlySet<string>): boolean {
  const words = foldForMatch(segment).split(" ").filter(Boolean);
  return words.length > 0 && words.every((w) => PLACE_WORDS.has(w) || extra.has(w));
}

/** True when a title segment only names the company the lead is about. */
function isCompanyName(segment: string, ownKey: string): boolean {
  return ownKey !== "" && companyKey(segment) === ownKey;
}

/**
 * The role part of a title: gender tags, place-only parentheses, trailing location segments and,
 * when the company is given, the company's own name ("(Kestrel Health)", ", Kestrel Health",
 * "Kestrel Health: ") removed. Not folded, so it can still be shown or searched for in a page.
 */
export function titleCore(title: string, location?: string, company?: string): string {
  const extra = new Set(foldForMatch(location ?? "").split(" ").filter(Boolean));
  const ownKey = company ? companyKey(company) : "";
  const noise = (segment: string): boolean => isPlace(segment, extra) || isCompanyName(segment, ownKey);
  // Titles are short; the cap keeps the backtracking in the segment patterns cheap on hostile input.
  let t = title
    .slice(0, 300)
    .replace(GENDER_TAG, " ")
    .replace(PAREN, (m, inner: string) => (noise(inner) ? " " : m))
    .replace(/\s+/g, " ")
    .trim();
  for (let i = 0; i < 3; i++) {
    const m = TRAILING_SEGMENT.exec(t);
    if (!m?.[1] || !m[2] || !noise(m[2])) break;
    t = m[1];
  }
  const lead = LEADING_SEGMENT.exec(t);
  if (lead?.[1] && lead[2] && isCompanyName(lead[1], ownKey)) t = lead[2];
  return t.replace(/\s+/g, " ").trim();
}

/** Abbreviations folded to one spelling, possibly several words. Seniority words are folded, never dropped. */
const SYNONYMS = new Map<string, string>([
  ["sr", "senior"],
  ["snr", "senior"],
  ["jr", "junior"],
  ["jnr", "junior"],
  ["mgr", "manager"],
  ["ops", "operations"],
  ["revops", "revenue operations"],
  ["bizops", "business operations"],
  ["salesops", "sales operations"],
  ["peopleops", "people operations"],
]);
const NOISE_WORDS = new Set(["the", "a", "an", "role", "position", "vacancy", "opening", "job", "hiring"]);

/** Tokens that make two otherwise similar titles different roles. */
const SENIORITY_WORDS = new Set([
  "intern", "internship", "graduate", "entry", "junior", "associate", "mid", "senior", "staff",
  "principal", "lead", "head", "director", "vp", "chief", "i", "ii", "iii", "iv",
]);

/**
 * Normalised title tokens: core title, possessives folded, abbreviations expanded, filler words
 * dropped. Pass the company to drop its name from the title.
 */
export function titleTokens(title: string, location?: string, company?: string): string[] {
  return foldForMatch(foldPossessives(titleCore(title, location, company)).replace(/&/g, " and "))
    .split(" ")
    .filter(Boolean)
    .flatMap((w) => (SYNONYMS.get(w) ?? w).split(" "))
    .filter((w) => !NOISE_WORDS.has(w));
}

export function titleKey(title: string, location?: string, company?: string): string {
  return titleTokens(title, location, company).join(" ");
}

/** The seniority words in a token list, sorted, as one string, so "senior" and "junior" never match. */
export function seniorityOf(tokens: string[]): string {
  return [...new Set(tokens.filter((t) => SENIORITY_WORDS.has(t)))].sort().join(" ");
}

export function jaccard(a: string[], b: string[]): number {
  const sa = new Set(a);
  const sb = new Set(b);
  if (sa.size === 0 && sb.size === 0) return 1;
  let both = 0;
  for (const t of sa) if (sb.has(t)) both++;
  return both / (sa.size + sb.size - both);
}

const REMOTE_WORDS = new Set(["remote", "anywhere", "worldwide", "distributed"]);
const ARRANGEMENT_WORDS = new Set(["hybrid", "onsite", "on", "site", "office", "based", "in", "first"]);

/**
 * Location bucket: the first place named, folded ("London, UK" -> "london", "Hybrid - Berlin" ->
 * "berlin"), or "remote". Empty when the location is unknown.
 */
export function locationBucket(location?: string): string {
  if (!location?.trim()) return "";
  const segments = location.split(/[,;|/()]|\s[-–]\s|\bor\b/i);
  for (const seg of segments) {
    const words = foldForMatch(seg).split(" ").filter(Boolean);
    if (words.some((w) => REMOTE_WORDS.has(w))) return "remote";
    const place = words.filter((w) => !ARRANGEMENT_WORDS.has(w)).join(" ");
    if (place) return place;
  }
  return "";
}

/**
 * Two locations are compatible when either is unknown, the buckets match, or one location text
 * names the other's bucket ("London or Remote" is compatible with "Remote" and with "London").
 */
export function locationsCompatible(a?: string, b?: string): boolean {
  const ba = locationBucket(a);
  const bb = locationBucket(b);
  if (!ba || !bb || ba === bb) return true;
  const fa = ` ${foldForMatch(a ?? "")} `;
  const fb = ` ${foldForMatch(b ?? "")} `;
  return fa.includes(` ${bb} `) || fb.includes(` ${ba} `);
}
