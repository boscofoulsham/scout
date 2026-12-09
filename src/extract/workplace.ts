// Workplace (remote, hybrid, onsite) and office days per week.
//
// Office days are set only when the posting states a number of days or names the days; "fully
// remote" and "office-based" leave them null, because neither says how many days. In order: a
// stated count next to an office word ("3 days a week in the office", "in office two days per
// week", "2 office days", "office-based role, four days a week"), a count tied to "hybrid"
// ("Hybrid, three days a week"), a count a week in a named place ("two days a week in
// Shoreditch"), then named weekdays ("in office Tuesday to Thursday", "Mondays and Wednesdays
// on-site"). A range such as "2-3 days" gives its lower bound, matching how years and headcount
// ranges are read.
//
// Workplace, in order: a strong onsite phrase with a stated count ("office-based, four days a
// week" is onsite), office days (1-4 hybrid, 5 onsite), "hybrid", strong remote phrases ("fully
// remote", "remote-first"), strong onsite phrases ("office-based", "full-time in the office"),
// other remote phrases ("remote role", "Remote (UK)"), then weak onsite phrases ("on-site",
// "in person"). "remote" on its own is not enough: "remote patient monitoring" says nothing
// about the job.

import type { Workplace } from "../types.ts";
import { after, before, hits, snippet, type Hit } from "./evidence.ts";
import { wordOrNumber } from "./numbers.ts";

interface Found<T> {
  value: T;
  evidence: string;
}

const DAYN = String.raw`[1-5]|one|two|three|four|five`;
// Place names may carry an apostrophe ("our King's Cross office").
const PLACE = String.raw`(?:(?:the|our|an?|their|your)\s+)?(?:[\w'’-]+\s+){0,3}?(?:office|offices|HQ|studio|hub|site|workspace|clinic|lab)\b`;
const ONSITE_WORD = String.raw`(?:on[- ]?site|in[- ]office|in[- ]person|office[- ]based|at\s+${PLACE}|in\s+${PLACE}|from\s+${PLACE})`;
const A_WEEK = String.raw`(?:\s*(?:a|per|each|every)\s+week|\s*/\s*(?:week|wk)|\s+pw|\s+weekly)`;
const PER_WEEK = `${A_WEEK}?`;
const COUNT = String.raw`(?:at\s+least\s+|minimum\s+(?:of\s+)?|up\s+to\s+)?(?<n>${DAYN})(?:\s*(?:-|–|to|or)\s*(?:${DAYN}))?`;
/** A short stretch of the same clause: no digits and no sentence break. */
const SAME_CLAUSE = String.raw`[^.;!?\d\n]{0,40}?`;

/** Ordered: the first pattern with a hit decides. */
const DAY_COUNT_PATTERNS: RegExp[] = [
  // "3 days a week in the office", "two days per week on-site", "2-3 days in our London office"
  new RegExp(String.raw`\b${COUNT}\s*(?:x\s*)?days?${PER_WEEK}\s*(?:,\s*)?${ONSITE_WORD}`, "gi"),
  // "in the office 3 days a week", "on-site for two days per week", "in the office on three days a week"
  new RegExp(String.raw`${ONSITE_WORD}\s*(?:(?:for|on)\s+)?${COUNT}\s*days?\b`, "gi"),
  // "2 office days per week", "three in-office days"
  new RegExp(String.raw`\b${COUNT}\s*(?:office|on[- ]?site|in[- ]office|in[- ]person)\s+days?\b`, "gi"),
  // "once a week in the office", "in the office twice a week"
  new RegExp(String.raw`\b(?<n>once|twice)\s+(?:a|per|each|every)\s+week\s*${ONSITE_WORD}`, "gi"),
  new RegExp(String.raw`${ONSITE_WORD}\s*(?<n>once|twice)\s+(?:a|per|each|every)\s+week`, "gi"),
  // Further along the same clause, with "a week" required: "an office-based role, four days a
  // week", "office based in Leeds, five days a week", "hybrid: three days a week"
  new RegExp(String.raw`(?:${ONSITE_WORD}|\bhybrid\b)${SAME_CLAUSE}\b${COUNT}\s*days?${A_WEEK}`, "gi"),
];

/** "two days a week in Shoreditch": a count a week in a capitalised place that is not a month. */
const DAYS_IN_PLACE = new RegExp(String.raw`\b${COUNT}\s*days?${A_WEEK}\s+(?:in|at)\s+(?<place>[A-Za-z][\w'’-]*)`, "gi");
const NOT_A_PLACE = /^(?:January|February|March|April|May|June|July|August|September|October|November|December|Q[1-4]|the|a|an|our|your|their|total)$/i;

const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri"];
const DAY = String.raw`(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri)(?:day)?s?`;
const DAY_RANGE = new RegExp(String.raw`\b(?<a>${DAY})\s*(?:-|–|to|through|until)\s*(?<b>${DAY})\b`, "gi");
const DAY_LIST = new RegExp(String.raw`\b${DAY}(?:\s*(?:,|and|&)\s*${DAY}){1,4}\b`, "gi");
const OFFICE_CONTEXT = /\b(?:office|on[- ]?site|in[- ]person|HQ|studio)\b(?!\s+hours)/i;

const HYBRID = /\bhybrid\b(?!\s+(?:cloud|apps?|application|mobile|infrastructure|vehicles?|cars?|engines?|search|architecture|systems?|data)\b)/gi;
const REMOTE_STRONG =
  /\b(?:fully[- ]remote|100%\s+remote|completely\s+remote|entirely\s+remote|remote[- ]first|remote[- ]only|fully\s+distributed|work\s+from\s+anywhere)\b/gi;
const ONSITE_STRONG =
  /\b(?:office[- ]based|(?:fully|100%)\s+(?:on[- ]?site|in[- ]office|in[- ]person)|on[- ]?site\s+(?:role|position|only|full[- ]time)|in[- ]office\s+(?:role|position|only|full[- ]time)|in[- ]person\s+role|full[- ]time\s+(?:in|at)\s+(?:the\s+|our\s+)?(?:office|HQ|studio)|(?:in|at)\s+(?:the\s+|our\s+)?(?:office|HQ|studio)\s+full[- ]time|not\s+(?:a\s+)?remote(?:\s+(?:role|position|job))?|no\s+remote(?:\s+working)?)\b/gi;
const REMOTE_GENERAL =
  /\bremote(?:ly)?(?:[- ]friendly)?\b(?:\s*[(,:;/.]|\s+[-–]|\s+(?:role|position|job|work(?:ing|er)?|team|opportunity|contract|basis|within|in|from|across|only|ok|possible|available|eligible|anywhere)\b|\s*$)|\b(?:work(?:ing)?|based|location:?|is|be|go)\s+remote(?:ly)?\b/gim;
const ONSITE_WEAK = /\b(?:on[- ]?site|in[- ]office|in[- ]person)\b/gi;
const NEGATED = /\b(?:not|no|non|never|isn't|aren't)[\s-]+(?:a\s+|fully\s+)?$/i;

function first(re: RegExp, text: string, skip?: (h: Hit) => boolean): Hit | undefined {
  return hits(re, text).find((h) => !skip?.(h));
}

function countDays(text: string): Found<number> | null {
  for (const re of DAY_COUNT_PATTERNS) {
    for (const h of hits(re, text)) {
      const n = wordOrNumber(h.groups.n ?? "");
      if (n !== null && n >= 1 && n <= 5) return { value: n, evidence: snippet(text, h.start, h.end) };
    }
  }
  for (const h of hits(DAYS_IN_PLACE, text)) {
    const place = h.groups.place ?? "";
    if (!/^[A-Z]/.test(place) || NOT_A_PLACE.test(place)) continue;
    const n = wordOrNumber(h.groups.n ?? "");
    if (n !== null && n >= 1 && n <= 5) return { value: n, evidence: snippet(text, h.start, h.end) };
  }
  return null;
}

function weekdayIndex(day: string): number {
  return WEEKDAYS.indexOf(day.slice(0, 3).toLowerCase());
}

function namedWeekdays(text: string): Found<number> | null {
  const inOfficeSentence = (h: Hit) => OFFICE_CONTEXT.test(before(text, h.start, 80) + h.text + after(text, h.end, 80));
  for (const h of hits(DAY_RANGE, text)) {
    const n = weekdayIndex(h.groups.b ?? "") - weekdayIndex(h.groups.a ?? "") + 1;
    if (n >= 1 && n <= 5 && inOfficeSentence(h)) return { value: n, evidence: snippet(text, h.start, h.end) };
  }
  for (const h of hits(DAY_LIST, text)) {
    const days = new Set(h.text.match(new RegExp(DAY, "gi"))?.map(weekdayIndex));
    if (days.size >= 2 && inOfficeSentence(h)) return { value: days.size, evidence: snippet(text, h.start, h.end) };
  }
  return null;
}

export function extractOfficeDays(text: string): Found<number> | null {
  return countDays(text) ?? namedWeekdays(text);
}

export function extractWorkplace(text: string, officeDays: Found<number> | null): Found<Workplace> | null {
  const negated = (h: Hit) => NEGATED.test(before(text, h.start, 20));
  if (officeDays) {
    // "An office-based role, four days a week" is onsite in the poster's own words, unless they also say hybrid.
    const onsite = officeDays.value < 5 && !first(HYBRID, text) ? first(ONSITE_STRONG, text) : undefined;
    if (onsite) return { value: "onsite", evidence: snippet(text, onsite.start, onsite.end) };
    return { value: officeDays.value >= 5 ? "onsite" : "hybrid", evidence: officeDays.evidence };
  }
  const order: [RegExp, Workplace, ((h: Hit) => boolean)?][] = [
    [HYBRID, "hybrid"],
    [REMOTE_STRONG, "remote", negated],
    [ONSITE_STRONG, "onsite"],
    [REMOTE_GENERAL, "remote", negated],
    [ONSITE_WEAK, "onsite"],
  ];
  for (const [re, value, skip] of order) {
    const h = first(re, text, skip);
    if (h) return { value, evidence: snippet(text, h.start, h.end) };
  }
  return null;
}
