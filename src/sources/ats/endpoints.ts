// Public job-board endpoints and hosted-board URL patterns for each supported ATS.
// Owned by the lead: used by both the ATS adapters (src/sources/ats/*) and discovery (src/watchlist/*).
// Every endpoint here is the vendor's public, unauthenticated board feed: the same data the
// company's own careers page shows. Terms and notes per vendor are in docs/sources.md.

import type { AtsType } from "../../types.ts";

export type BoardAts = Exclude<AtsType, "careers-page">;

export interface AtsEndpoint {
  type: BoardAts;
  /** URL that lists all published postings for a board. */
  listUrl(board: string): string;
  /** Public page a human would open for the board. */
  boardPageUrl(board: string): string;
  /**
   * Patterns that identify the ATS and capture the board id (group 1) from a careers URL,
   * a link on a careers page, or an embed script src. Matched case-insensitively.
   */
  patterns: RegExp[];
  /** Response format of listUrl. */
  format: "json" | "xml" | "rss";
}

const enc = encodeURIComponent;

export const ATS_ENDPOINTS: Record<BoardAts, AtsEndpoint> = {
  ashby: {
    type: "ashby",
    listUrl: (b) => `https://api.ashbyhq.com/posting-api/job-board/${enc(b)}?includeCompensation=true`,
    boardPageUrl: (b) => `https://jobs.ashbyhq.com/${enc(b)}`,
    patterns: [
      /jobs\.ashbyhq\.com\/([A-Za-z0-9._~%-]+)/i,
      /api\.ashbyhq\.com\/posting-api\/job-board\/([A-Za-z0-9._~%-]+)/i,
      /ashbyhq\.com\/embed\?[^"']*organizationHostedJobsPageName=([A-Za-z0-9._~%-]+)/i,
    ],
    format: "json",
  },
  lever: {
    type: "lever",
    listUrl: (b) => `https://api.lever.co/v0/postings/${enc(b)}?mode=json`,
    boardPageUrl: (b) => `https://jobs.lever.co/${enc(b)}`,
    patterns: [
      /jobs\.(?:eu\.)?lever\.co\/([A-Za-z0-9._~%-]+)/i,
      /api\.(?:eu\.)?lever\.co\/v0\/postings\/([A-Za-z0-9._~%-]+)/i,
    ],
    format: "json",
  },
  greenhouse: {
    type: "greenhouse",
    listUrl: (b) => `https://boards-api.greenhouse.io/v1/boards/${enc(b)}/jobs?content=true`,
    boardPageUrl: (b) => `https://job-boards.greenhouse.io/${enc(b)}`,
    patterns: [
      /(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/(?!embed\b)([A-Za-z0-9._~%-]+)/i,
      /boards-api\.greenhouse\.io\/v1\/boards\/([A-Za-z0-9._~%-]+)/i,
      /greenhouse\.io\/embed\/job_board(?:\/js)?\?for=([A-Za-z0-9._~%-]+)/i,
    ],
    format: "json",
  },
  workable: {
    type: "workable",
    listUrl: (b) => `https://apply.workable.com/api/v1/widget/accounts/${enc(b)}?details=true`,
    boardPageUrl: (b) => `https://apply.workable.com/${enc(b)}/`,
    patterns: [
      /apply\.workable\.com\/(?!api\b|j\/)([A-Za-z0-9._~%-]+)/i,
      /([A-Za-z0-9-]+)\.workable\.com/i,
      /workable\.com\/api\/v1\/widget\/accounts\/([A-Za-z0-9._~%-]+)/i,
    ],
    format: "json",
  },
  teamtailor: {
    type: "teamtailor",
    // Teamtailor's JSON API needs a company key; the public career site publishes an RSS feed.
    listUrl: (b) => `https://${enc(b)}.teamtailor.com/jobs.rss`,
    boardPageUrl: (b) => `https://${enc(b)}.teamtailor.com/jobs`,
    patterns: [/([A-Za-z0-9-]+)\.teamtailor\.com/i],
    format: "rss",
  },
  recruitee: {
    type: "recruitee",
    listUrl: (b) => `https://${enc(b)}.recruitee.com/api/offers/`,
    boardPageUrl: (b) => `https://${enc(b)}.recruitee.com/`,
    patterns: [/([A-Za-z0-9-]+)\.recruitee\.com/i],
    format: "json",
  },
  personio: {
    type: "personio",
    listUrl: (b) => `https://${enc(b)}.jobs.personio.de/xml`,
    boardPageUrl: (b) => `https://${enc(b)}.jobs.personio.de/`,
    patterns: [/([A-Za-z0-9-]+)\.jobs\.personio\.(?:de|com)/i],
    format: "xml",
  },
  smartrecruiters: {
    type: "smartrecruiters",
    listUrl: (b) => `https://api.smartrecruiters.com/v1/companies/${enc(b)}/postings?limit=100`,
    boardPageUrl: (b) => `https://jobs.smartrecruiters.com/${enc(b)}`,
    patterns: [
      /(?:jobs|careers)\.smartrecruiters\.com\/([A-Za-z0-9._~%-]+)/i,
      /api\.smartrecruiters\.com\/v1\/companies\/([A-Za-z0-9._~%-]+)/i,
    ],
    format: "json",
  },
};

export const BOARD_ATS: readonly BoardAts[] = Object.keys(ATS_ENDPOINTS) as BoardAts[];
