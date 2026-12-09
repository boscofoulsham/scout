// Number parsing for postings: number words and amounts written with British, US or European separators.

const WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  once: 1,
  twice: 2,
};

/** Alternation for number words up to ten, for use inside a RegExp. */
export const SMALL_WORDS = "one|two|three|four|five|six|seven|eight|nine|ten";
/** Alternation for number words used in team sizes. */
export const TEAM_WORDS =
  "two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty";

/** "3", "three", "once" to a number; null when it is neither. */
export function wordOrNumber(s: string): number | null {
  const t = s.trim().toLowerCase();
  if (/^\d+$/.test(t)) return Number(t);
  return WORDS[t] ?? null;
}

/**
 * "55,000", "60.000", "60 000", "1,234.56", "4.5", "12,50" to a number.
 * A separator followed by exactly three digits is a thousands separator; one followed by one or
 * two digits at the end is the decimal mark. That reads "€60.000" as sixty thousand and "£4.5k" as 4.5.
 */
export function parseAmount(s: string): number | null {
  const t = s.replace(/[\u00a0\u202f ]/g, " ").trim();
  if (!/^\d[\d., ]*$/.test(t)) return null;
  const dec = /[.,](\d{1,2})$/.exec(t);
  const intPart = dec ? t.slice(0, dec.index) : t;
  const digits = intPart.replace(/[., ]/g, "");
  const n = Number(`${digits}${dec ? `.${dec[1]}` : ""}`);
  return Number.isFinite(n) ? n : null;
}

/** Headcount number: digits with optional thousands commas, or a number word. */
export function parseCount(s: string): number | null {
  const t = s.trim().toLowerCase();
  if (/^\d{1,3}(?:,\d{3})+$/.test(t)) return Number(t.replace(/,/g, ""));
  return wordOrNumber(t);
}
