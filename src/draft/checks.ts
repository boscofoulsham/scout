// Copy checks: cheap, deterministic guards on text a human is about to edit and send.
import type { CopyCheckResult } from "../types.ts";
import { escapeRegExp } from "../util/text.ts";

/** Hype and filler that makes outreach read as mass mail. The pipeline's own list is added to these. */
export const DEFAULT_BANNED_WORDS: readonly string[] = [
  "revolutionary",
  "seamless",
  "cutting-edge",
  "cutting edge",
  "game-changing",
  "game changing",
  "leverage",
  "synergy",
  "passionate",
  "rockstar",
  "ninja",
  "delve",
  "unlock",
  "supercharge",
  "excited to apply",
  "I hope this finds you well",
];

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** Whole-word, case-insensitive matches of the default and extra banned phrases, in list order. */
export function findBanned(text: string, extra: readonly string[]): string[] {
  const seen = new Set<string>();
  const found: string[] = [];
  for (const raw of [...DEFAULT_BANNED_WORDS, ...extra]) {
    const phrase = raw.trim().slice(0, 100);
    const key = phrase.toLowerCase();
    if (!phrase || seen.has(key)) continue;
    seen.add(key);
    // Letters and digits bound a word; the phrase itself is escaped because config is data.
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(phrase)}(?![\\p{L}\\p{N}_])`, "iu");
    if (re.test(text)) found.push(phrase);
  }
  return found;
}

const PLACEHOLDER = /\{[^{}\n]{0,80}\}|\[[^[\]\n]{0,80}\]|\bTODO\b/g;
const BAD_OPENER = /^\s*(dear\s+sir(\s*\/\s*|\s+or\s+)?madam|dear\s+sirs?|dear\s+madam|to whom it may concern)\b/i;

/** Copy checks: word limit, no em dashes, banned hype words, no unfilled placeholders, no exclamation pile-ups, plain opening. */
export function copyChecks(text: string, opts: { maxWords: number; bannedWords: string[] }): CopyCheckResult[] {
  const words = countWords(text);
  const banned = findBanned(text, opts.bannedWords);
  const placeholders = [...new Set(text.match(PLACEHOLDER) ?? [])];
  const bangs = (text.match(/!/g) ?? []).length;
  const hasDash = /\u2014|\s\u2013\s/.test(text);

  return [
    {
      id: "word-limit",
      passed: words <= opts.maxWords,
      detail:
        words <= opts.maxWords
          ? `${words} words (limit ${opts.maxWords})`
          : `${words} words, ${words - opts.maxWords} over the limit of ${opts.maxWords}`,
    },
    {
      id: "no-em-dash",
      passed: !hasDash,
      detail: hasDash ? "contains an em dash or a spaced en dash" : "no em or spaced en dashes",
    },
    {
      id: "banned-words",
      passed: banned.length === 0,
      detail: banned.length ? `found: ${banned.join(", ")}` : "no banned words",
    },
    {
      id: "no-placeholders",
      passed: placeholders.length === 0,
      detail: placeholders.length ? `leftover: ${placeholders.slice(0, 5).join(", ")}` : "no leftover placeholders",
    },
    {
      id: "no-exclamation-runs",
      passed: bangs <= 1 && !text.includes("!!"),
      detail: bangs <= 1 && !text.includes("!!") ? `${bangs} exclamation mark${bangs === 1 ? "" : "s"}` : `${bangs} exclamation marks, at most one allowed`,
    },
    {
      id: "plain-start",
      passed: !BAD_OPENER.test(text),
      detail: BAD_OPENER.test(text) ? "opens with a stock salutation" : "opens plainly",
    },
  ];
}
