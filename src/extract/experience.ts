// Minimum years of experience asked for.
//
// Every "N years" (also "N+ years", "N-M years", "five years", "N yrs") is a candidate. A candidate
// is rejected when its context is company history or contract terms ("founded 5 years ago",
// "across its 6 years in operation", "vesting over 4 years", "a 2 year contract"), and accepted when its context asks for experience
// ("at least", "you have", "of experience", "working in"). The first accepted candidate wins and
// the lower bound of a range is used.

import { after, before, hits, snippet } from "./evidence.ts";
import { SMALL_WORDS, wordOrNumber } from "./numbers.ts";

const NUM = `\\d{1,2}|${SMALL_WORDS}`;
const YEARS = new RegExp(
  String.raw`(?<![\w.£$€])(?<n>${NUM})(?:\s*\+|\s+plus)?(?:\s*(?:-|–|to|or)\s*(?<m>${NUM}))?(?:\s+or\s+more)?\s*\+?\s*(?:years?|yrs?)\b(?:['’]s?)?\+?`,
  "gi",
);

const REJECT_BEFORE =
  /(?:\b(?:(?:founded|established|launched|trading|operating|existed|in business|live|running)(?:\s+for)?|around for|vest\w*(?:\s+\w+){0,2}|cliff of|contract of|term of|for the (?:past|last|next)|(?:across|in|over|during|after) (?:its|their)|(?:over|in|during|within) the (?:past|last|next|first)|within|every|next|after|aged?|under)\s*(?:(?:about|almost|nearly|over|more than|just|around|the|a|an)\s+)*)$/i;
const REJECT_AFTER =
  /^\s*(?:\+\s*)?(?:ago|old|running|later|from now|in business|in operation|in existence|behind (?:it|us|them)|in the market|of (?:runway|growth|trading|history|operations?|building (?:the|our))|vesting|vest|cliff|contract|fixed[- ]term|warranty|guarantee|on\b)/i;
const ACCEPT_BEFORE =
  /(?:\b(?:experience|at least|minimum(?: of)?|min\.?|you have|you've|you’ve|you bring|you'll have|you will have|with|have|bring|requires?|required|ideally|looking for|need|needs|over|more than|having)\b|\bexp\.?)[\s:(-]*(?:(?:a|an|the|about|around|approximately|roughly|ideally|solid|good)\s+)?$/i;
const ACCEPT_AFTER =
  /^\s*(?:\+\s*)?(?:or more\s+)?(?:of\s+)?(?:(?:[\w'’-]+\s+){0,4}?(?:experience|exp\b|background|track record)|working|in\b|as\b|at\b|building|leading|managing|doing|developing|writing|using|with\b|hands-on|professional|industry|commercial|relevant|post-qualification|PQE)/i;
const EXPERIENCE_WORD = /\bexperience\b|\bexp\b/i;

export function extractYears(text: string): { value: number; evidence: string } | null {
  for (const h of hits(YEARS, text)) {
    const pre = before(text, h.start, 50);
    const post = after(text, h.end, 70);
    if (REJECT_BEFORE.test(pre) || REJECT_AFTER.test(post)) continue;
    if (!(ACCEPT_BEFORE.test(pre) || ACCEPT_AFTER.test(post) || EXPERIENCE_WORD.test(pre + post))) continue;
    const n = wordOrNumber(h.groups.n ?? "");
    if (n === null || n > 30) continue;
    return { value: n, evidence: snippet(text, h.start, h.end) };
  }
  return null;
}
