// Company stage and headcount.
//
// Stage: every stage mention is a candidate. Mentions about other companies ("we invest in seed
// startups", "we help Series A founders") or about the future ("ahead of our Series A") are
// dropped. A recruiter's "our client, a Series A fintech" describes the employer, so it stays.
// Mentions that describe this company ("we are a Series A startup", "backed by our £4m seed
// round") beat bare ones ("Series A"); among equals the later stage wins, since a company that
// names its seed and its Series A is now at Series A.
//
// Headcount: the company's own size first ("a company of around 900 people", "a 48-person Series A
// software company"), then team phrases ("a team of 12", "15-person team", "we're 30 strong",
// "headcount of 40"), then "N people/employees/staff" unless the people are users, customers or a
// waiting list. Ranges give the lower bound. A functional team ("a data team of 4") is not the
// company. In a deal announcement ("Northfold led the £5m seed round in Pebble"), the staff of the
// company that raised belong to the investee, so only the announcer's own size counts there
// ("the firm has 7 staff", "we are a team of 6").

import type { CompanyStage } from "../types.ts";
import { after, before, hits, snippet, type Hit } from "./evidence.ts";
import { TEAM_WORDS, parseCount } from "./numbers.ts";

interface Found<T> {
  value: T;
  evidence: string;
}

const STAGES: [CompanyStage, RegExp][] = [
  ["pre-seed", /\bpre[- ]?seed\b/gi],
  ["seed", /(?<!pre[- ]?)\bseed\b(?![- ](?:data|phrase|script))/gi],
  ["series-a", /\bseries[- ]a\b/gi],
  ["series-b", /\bseries[- ]b\b/gi],
  ["series-c-plus", /\bseries[- ][c-h]\b|\b(?:growth|late)[- ]stage\b|\bpre[- ]IPO\b|\bgrowth (?:equity|round)\b/gi],
  [
    "public",
    /\b(?:publicly[- ](?:listed|traded|quoted)|(?:listed|traded|quoted) on the (?:London Stock Exchange|LSE|NYSE|NASDAQ|AIM|FTSE)|(?:NYSE|NASDAQ|LSE|FTSE(?: \d+)?|AIM)[- ]listed|listed company|public company|plc|went public|(?:since|following|after) (?:our|its|the) IPO|(?:completed|completing) (?:our|its|an) IPO)\b/gi,
  ],
  [
    "bootstrapped",
    /\b(?:bootstrapped|self[- ]funded|founder[- ]funded|no (?:outside|external|venture|VC) (?:funding|investment|investors|capital|money)|never (?:raised|taken) (?:any )?(?:outside |external |venture |VC )?(?:funding|investment|money|capital)|without (?:any )?(?:outside|external|venture|VC) (?:funding|investment|capital)|profitable without (?:any )?(?:funding|investment|investors))\b/gi,
  ],
];
const RANK: Record<CompanyStage, number> = {
  bootstrapped: 0,
  "pre-seed": 1,
  seed: 2,
  "series-a": 3,
  "series-b": 4,
  "series-c-plus": 5,
  public: 6,
};

const OTHERS_BEFORE =
  /\b(?:invest(?:s|ing)?(?: in)?|back(?:s|ing)?|help(?:s|ing)?|support(?:s|ing)?|serv(?:e|es|ing)|work(?:s|ing)? with|founders? of|customers?|clients|client(?!,?\s+(?:is\s+)?an?\b)|portfolio|partner(?:s|ing)? with)\b[^.]{0,25}$/i;
const OTHERS_AFTER = /^[- ]?(?:stage\s+)?(?:startups|companies|founders|businesses|teams|funds|investors and|investing)\b/i;
const FUTURE_BEFORE =
  /\b(?:next|upcoming|ahead of|preparing|prepare|towards?|planning|plans? to|road to|path to|before|will|raise (?:our|a)|raising (?:our|a)|close (?:our|a)|closing (?:our|a))\b[^.]{0,30}$/i;
const SELF_BEFORE =
  /\b(?:we(?:'re|’re| are)(?: now)?(?: an?)?|we've|we’ve|we have|our|recently|just|closed|raised|announced|backed by|fresh(?:ly)? (?:off|from)|following|completed|secured|landed|stage:?|funding:?)\b[^.]{0,30}$/i;
const SELF_AFTER = /^[- ]?(?:stage\b|funded\b|backed\b|round\b|funding\b|startup\b|company\b|business\b|scale-?up\b|investment\b)/i;

export function extractStage(text: string): Found<CompanyStage> | null {
  let best: { stage: CompanyStage; strength: number; start: number; end: number } | null = null;
  for (const [stage, re] of STAGES) {
    for (const h of hits(re, text)) {
      const pre = before(text, h.start, 50);
      const post = after(text, h.end, 30);
      if (stage !== "bootstrapped" && stage !== "public") {
        if (OTHERS_BEFORE.test(pre) || OTHERS_AFTER.test(post) || FUTURE_BEFORE.test(pre)) continue;
      }
      const strength = SELF_BEFORE.test(pre) || SELF_AFTER.test(post) ? 1 : 0;
      const better =
        !best || strength > best.strength || (strength === best.strength && RANK[stage] > RANK[best.stage]);
      if (better) best = { stage, strength, start: h.start, end: h.end };
    }
  }
  return best ? { value: best.stage, evidence: snippet(text, best.start, best.end) } : null;
}

const N = String.raw`\d{1,3}(?:,\d{3})+|\d{1,6}|${TEAM_WORDS}`;
const APPROX = String.raw`(?:(?:about|around|roughly|approximately|approx\.?|nearly|almost|over|just over|just under|more than|~)\s*)?`;
const RANGE = String.raw`(?<n>${N})(?:\s*(?:-|–|to)\s*(?:${N}))?\+?`;
const PEOPLE = String.raw`(?:people|employees|staff|team members|colleagues|FTEs?|full[- ]time employees|humans|folks|of us)`;
const ORG = String.raw`(?:company|startup|start-up|business|scale-?up|firm|organisation|organization)`;
const FUNCTIONS =
  /\b(?:engineering|data|product|design|sales|marketing|ops|operations|finance|analytics|tech|dev|development|platform|growth|support|research|clinical|ML|AI|security|people|success|legal|brand|content|infrastructure|mobile|frontend|backend)\s*$/i;

/** Ordered: the first pattern with an accepted hit decides. */
const TEAM_PATTERNS: RegExp[] = [
  // "a company of around 900 people", "a Series A business of 45 employees"
  new RegExp(String.raw`\b${ORG}\s+of\s+${APPROX}${RANGE}\s*${PEOPLE}`, "gi"),
  // "a 48-person Series A software company", "a 30 person startup"
  new RegExp(String.raw`\b${RANGE}[- ](?:person|people|strong|member)\s+(?:[\w-]+\s+){0,3}?${ORG}\b`, "gi"),
  // "a team of 12", "our team of about 40 people"
  new RegExp(String.raw`\bteam\s+of\s+${APPROX}${RANGE}`, "gi"),
  // "15-person team", "12-strong team"
  new RegExp(String.raw`\b${RANGE}[- ](?:person|people|strong|member)[- ]team\b`, "gi"),
  // "we're 30 strong", "we are 40 people", "we've grown to 60 employees"
  new RegExp(
    String.raw`\b(?:we(?:'re|’re| are)(?: now)?|we(?:'ve|’ve| have) grown to|grown to|team is(?: now)?|company is)\s+${APPROX}${RANGE}\s*(?:${PEOPLE}|strong)\b`,
    "gi",
  ),
  // "headcount of 40", "Headcount: 35"
  new RegExp(String.raw`\bheadcount(?:\s+(?:of|is))?:?\s+${APPROX}${RANGE}`, "gi"),
];
const GENERIC = new RegExp(String.raw`\b${APPROX}${RANGE}\s*${PEOPLE}\b`, "gi");
const NOT_STAFF_BEFORE =
  /\b(?:used by|trusted by|loved by|serv(?:e|es|ed|ing)|help(?:s|ed|ing)?|reach(?:es|ed|ing)?|support(?:s|ed|ing)?|for|millions? of|thousands of|customers|clients|companies with|businesses with|firms with|organisations with|organizations with|teams with|1 in|one in|out of|(?:waiting |wait)?list of|waitlist of|community of|network of|audience of)\s+(?:\w+\s+){0,2}$/i;
const NOT_STAFF_AFTER = /^\s*(?:use|rely|trust|every|each|daily|a (?:day|week|month|year)|have (?:used|signed|joined)|signed|who (?:use|rely|trust))/i;

/** An investor announcing a deal in another company: "led the £2m seed round in Fernhollow". */
const DEAL_NEWS =
  /\b(?:led|leads|co-led|co-leads|joined|joins|invested in|invests in|participated in|backs|backed)\b(?:[^.\n]|\.(?=\d)){0,60}?\b(?:round|pre-seed|seed|series [a-h])\b/i;
/** The announcer talking about itself, as the subject just before a staff count. */
const SELF_SUBJECT =
  /\b(?:we|our|us|the (?:firm|fund|team|partnership|collective|network|practice))\b[^.]{0,40}$/i;

function count(text: string, h: Hit): Found<number> | null {
  const n = parseCount(h.groups.n ?? "");
  return n !== null && n >= 2 && n <= 1_000_000 ? { value: n, evidence: snippet(text, h.start, h.end) } : null;
}

export function extractHeadcount(text: string): Found<number> | null {
  const deal = DEAL_NEWS.test(text);
  // In deal news a count counts only when the announcer is the subject of its sentence.
  const aboutOthers = (h: Hit) => deal && !SELF_SUBJECT.test(before(text, h.start, 80));
  for (const re of TEAM_PATTERNS) {
    for (const h of hits(re, text)) {
      const pre = before(text, h.start, 40);
      if (/^team/i.test(h.text) && FUNCTIONS.test(pre)) continue;
      if (aboutOthers(h)) continue;
      const found = count(text, h);
      if (found) return found;
    }
  }
  for (const h of hits(GENERIC, text)) {
    const pre = before(text, h.start, 40);
    if (NOT_STAFF_BEFORE.test(pre) || NOT_STAFF_AFTER.test(after(text, h.end, 30))) continue;
    if (aboutOthers(h)) continue;
    const found = count(text, h);
    if (found) return found;
  }
  return null;
}
