// Drafts and copy checks. Deterministic templates: nothing here calls a model and nothing is ever sent.
// Every sentence comes from the lead, the profile or the score; a draft never states a fact that is not in one of them.
import type { Pipeline } from "../config/schema.ts";
import type { CopyCheckResult, Draft, Lead, Signal } from "../types.ts";
import { clip } from "../util/text.ts";
import { copyChecks, countWords } from "./checks.ts";

export { copyChecks, DEFAULT_BANNED_WORDS } from "./checks.ts";

const RECENT_SIGNAL_DAYS = 45;

/** Lead text goes into prose: one line, no dashes used as punctuation, nothing that looks like a placeholder. */
function plain(s: string): string {
  return s
    .replace(/\s+/g, " ")
    .replace(/\s[\u2013\u2014]\s/g, ", ")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[{}]/g, "")
    .replace(/\[([^\]]*)\]/g, "($1)")
    .replace(/[[\]]/g, "")
    .trim();
}

function stripEnd(s: string): string {
  return s.replace(/[\s.!?,;:]+$/, "");
}

function sentence(s: string): string {
  const t = plain(s);
  return t && !/[.!?]$/.test(t) ? `${t}.` : t;
}

function firstSentence(s: string): string {
  const t = plain(s);
  return t.split(/(?<=[.!?])\s+/)[0] ?? "";
}

function detailString(signal: Signal | undefined, ...keys: string[]): string {
  for (const k of keys) {
    const v = signal?.details?.[k];
    if (typeof v === "string" && v.trim()) return plain(v);
  }
  return "";
}

const SYMBOLS: Record<string, string> = { GBP: "£", USD: "$", EUR: "€" };

function amountLabel(amount: unknown, currency: unknown): string {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0 || typeof currency !== "string") return "";
  const symbol = SYMBOLS[currency.toUpperCase()] ?? `${currency.toUpperCase()} `;
  const short = (n: number, unit: string) => `${symbol}${Number(n.toFixed(1))}${unit}`;
  if (amount >= 1e9) return short(amount / 1e9, "bn");
  if (amount >= 1e6) return short(amount / 1e6, "m");
  if (amount >= 1e3) return short(amount / 1e3, "k");
  return short(amount, "");
}

/** "£4m seed round", "Series A round", "£4m raise" or "" when the signal states neither. */
function roundLabel(signal: Signal | undefined): string {
  if (signal?.kind !== "funding") return "";
  const round = detailString(signal, "round");
  const amount = amountLabel(signal.details?.amount, signal.details?.currency);
  if (round) {
    const named = /round$/i.test(round) ? round : `${round} round`;
    return amount ? `${amount} ${named}` : named;
  }
  return amount ? `${amount} raise` : "";
}

function isRecent(signal: Signal | undefined, now: Date): boolean {
  if (!signal) return false;
  const at = Date.parse(signal.at);
  const ageDays = (now.getTime() - at) / 86_400_000;
  return Number.isFinite(at) && ageDays >= -1 && ageDays <= RECENT_SIGNAL_DAYS;
}

/** Addressee: a named contact only when the signal gives one, else the company team. */
function addressee(lead: Lead): string {
  const contact = detailString(lead.signal, "contact", "founder", "person");
  if (contact) return contact.split(" ")[0] ?? contact;
  const company = plain(lead.company);
  return company ? `${company} team` : "there";
}

function signOff(pipeline: Pipeline): string {
  const s = pipeline.profile.sign_off.trim() || pipeline.profile.name.trim();
  return s
    .split("\n")
    .map(plain)
    .filter(Boolean)
    .join("\n");
}

/** Matched prefer rules by points, using the rule's description when the config has one. */
function matchedPreferences(lead: Lead, pipeline: Pipeline): string[] {
  const described = new Map(pipeline.criteria.prefer.map((r) => [r.id, r.description]));
  return (lead.score?.rules ?? [])
    .filter((r) => r.kind === "prefer" && r.matched)
    .sort((a, b) => b.points - a.points)
    .map((r) => stripEnd(plain(described.get(r.ruleId) || r.reason)))
    .filter(Boolean);
}

/** One line on why this lead, from the score first and the signal second. Empty when neither says anything. */
function reasonLine(lead: Lead, pipeline: Pipeline): string {
  const prefs = matchedPreferences(lead, pipeline).slice(0, 2);
  if (prefs.length) return `What caught my eye: ${prefs.join(", ")}.`;
  if (lead.signal?.headline) return `I saw the news: ${clip(stripEnd(plain(lead.signal.headline)), 120)}.`;
  return "";
}

/** Keeps whole sentences from the start while they fit; hard-cuts only when the first sentence alone is too long. */
function fitToWords(text: string, maxWords: number): string {
  if (countWords(text) <= maxWords) return text;
  const sentences = text.split(/(?<=[.!?])\s+/);
  let kept = "";
  for (const s of sentences) {
    const next = kept ? `${kept} ${s}` : s;
    if (countWords(next) > maxWords) break;
    kept = next;
  }
  if (kept) return kept;
  return `${stripEnd(text.split(/\s+/).slice(0, maxWords).join(" "))}.`;
}

/** Tries the full draft, then drops the profile line, then the reason, then cuts on a sentence boundary. */
function fitParts(build: (withProfile: boolean, withReason: boolean) => string, maxWords: number): string {
  for (const [p, r] of [[true, true], [false, true], [false, false]] as const) {
    const text = build(p, r);
    if (countWords(text) <= maxWords) return text;
  }
  return fitToWords(build(false, false), maxWords);
}

function join(parts: string[]): string {
  return parts.filter(Boolean).join(" ").replace(/ +/g, " ");
}

function withSignOff(body: string, sign: string): string {
  return sign ? `${body}\n${sign}` : body;
}

const ASKS: Record<Pipeline["kind"], string> = {
  role: "Can I send you my CV?",
  company: "Would a short call make sense?",
  investor: "Would you be open to a short intro call?",
  partner: "Would a short call to see if there is a fit make sense?",
};

function outreachText(lead: Lead, pipeline: Pipeline, now: Date): string {
  const hello = `Hi ${addressee(lead)},`;
  const sign = signOff(pipeline);
  const profile = sentence(firstSentence(pipeline.profile.summary));
  const reason = reasonLine(lead, pipeline);
  const round = isRecent(lead.signal, now) ? roundLabel(lead.signal) : "";
  const ask = ASKS[pipeline.kind];

  if (pipeline.kind === "role") {
    // Jobs outreach stays short: congratulate only on a recent, stated raise, then ask to send a CV.
    const opener = round ? `${hello} congrats on the ${round}!` : hello;
    return fitParts((withProfile) => withSignOff(join([opener, withProfile ? profile : "", ask]), sign), pipeline.drafts.max_words);
  }
  return fitParts(
    (withProfile, withReason) => withSignOff(join([hello, withReason ? reason : "", withProfile ? profile : "", ask]), sign),
    pipeline.drafts.max_words,
  );
}

function applicationText(lead: Lead, pipeline: Pipeline): string {
  const title = plain(lead.title);
  // Short on purpose: the ask, one line about you, your name. Why it fits is in the digest, not the note.
  const ask = title ? `I'd love to be considered for the ${title} role.` : "I'd love to be considered for this role.";
  const sign = signOff(pipeline);
  const profile = sentence(firstSentence(pipeline.profile.summary));
  return fitParts((withProfile) => withSignOff(join([`Hi ${addressee(lead)},`, ask, withProfile ? profile : ""]), sign), pipeline.drafts.max_words);
}

/** Fills {name}, {company}, {title}, {reason}, {sign_off}, {profile}, {round} in one pass, so a value is never expanded twice. */
function fromTemplate(template: string, lead: Lead, pipeline: Pipeline, now: Date): string {
  const values: Record<string, string> = {
    name: addressee(lead),
    company: plain(lead.company),
    title: plain(lead.title),
    reason: reasonLine(lead, pipeline),
    sign_off: signOff(pipeline),
    profile: sentence(firstSentence(pipeline.profile.summary)),
    round: isRecent(lead.signal, now) ? roundLabel(lead.signal) : "",
  };
  const filled = template.replace(/\{(name|company|title|reason|sign_off|profile|round)\}/g, (_m, k: string) => values[k] ?? "");
  return filled
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").replace(/ ([,.!?])/g, "$1").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function finish(kind: Draft["kind"], text: string, pipeline: Pipeline, now: Date): Draft {
  const checks: CopyCheckResult[] = copyChecks(text, {
    maxWords: pipeline.drafts.max_words,
    bannedWords: pipeline.drafts.banned_words,
  });
  return { kind, text, wordCount: countWords(text), checks, createdAt: now.toISOString() };
}

/**
 * A draft for the human to edit and send. "application-note" suits a role; "outreach" suits a company with no role yet
 * (and every non-job pipeline). A pipeline's drafts.template, when set, replaces the defaults.
 */
export function draftFor(lead: Lead, pipeline: Pipeline, kind: Draft["kind"], now: Date): Draft {
  if (kind === "follow-up") return followUpDraft(lead, quietDaysOf(lead, now), 1, pipeline, now);
  const template = pipeline.drafts.template;
  let text: string;
  if (template) text = fitToWords(fromTemplate(template, lead, pipeline, now), pipeline.drafts.max_words);
  else if (kind === "application-note" && pipeline.kind === "role" && !lead.signal) text = applicationText(lead, pipeline);
  else text = outreachText(lead, pipeline, now);
  return finish(kind, text, pipeline, now);
}

function appliedAt(lead: Lead): string | undefined {
  return [...lead.stageHistory].reverse().find((e) => e.stage === "applied")?.at;
}

function quietDaysOf(lead: Lead, now: Date): number {
  const last = lead.stageHistory.at(-1)?.at ?? lead.lastSeenAt;
  const days = Math.floor((now.getTime() - Date.parse(last)) / 86_400_000);
  return Number.isFinite(days) && days > 0 ? days : 0;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function longDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** Nudge 1 is a polite check-in naming what and when; nudge 2 and later are shorter and offer to close the loop. */
export function followUpDraft(lead: Lead, quietDays: number, nudge: number, pipeline: Pipeline, now: Date): Draft {
  const hello = `Hi ${addressee(lead)},`;
  const sign = signOff(pipeline);
  const title = plain(lead.title);
  const company = plain(lead.company);
  const isRole = pipeline.kind === "role" && !lead.signal;
  const subject = isRole
    ? `the ${title || "open"} role${company ? ` at ${company}` : ""}`
    : `my earlier note${company ? ` to ${company}` : ""}`;

  let body: string;
  if (nudge <= 1) {
    const when = appliedAt(lead) ? longDate(appliedAt(lead) as string) : "";
    const sent = isRole ? "my application" : "my note";
    const timing = when
      ? `${sent === "my note" ? "I wrote" : "I applied"} on ${when}`
      : quietDays > 0
        ? `I have not heard back in ${quietDays} days`
        : "";
    body = join([
      hello,
      `just checking in on ${isRole ? `my application for ${subject}` : subject}${timing ? ` (${timing})` : ""}.`,
      "Happy to share anything else that would help.",
    ]);
  } else {
    body = join([
      hello,
      `one last nudge on ${subject}.`,
      "If the timing is wrong, no problem, and I am happy to close the loop.",
    ]);
  }
  return finish("follow-up", fitToWords(withSignOff(body, sign), pipeline.drafts.max_words), pipeline, now);
}
