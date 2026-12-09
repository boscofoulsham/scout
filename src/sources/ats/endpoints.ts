// Public job-board endpoints and hosted-board URL patterns for each supported ATS.
// Every endpoint here is the vendor's public, unauthenticated board feed: the same data the
// company's own careers page shows. Terms and notes per vendor are in docs/sources.md.
// SmartRecruiters is not supported: no public, key-free postings endpoint could be confirmed in its docs.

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
   * They run over whole fetched pages, so every quantifier is bounded, and a board taken from a
   * subdomain must start the hostname: without the lookbehind, a long run of letters is retried
   * from every position and costs seconds.
   */
  patterns: RegExp[];
  /** Response format of listUrl. */
  format: "json" | "xml" | "rss";
  /**
   * For feeds that return one page at a time: listUrl is the first page and asks for pageSize
   * postings; pageUrl gives the page that starts at a later offset. A full page means there may be more.
   */
  paging?: { pageSize: number; pageUrl(board: string, offset: number): string };
}

const enc = encodeURIComponent;

export const ATS_ENDPOINTS: Record<BoardAts, AtsEndpoint> = {
  ashby: {
    type: "ashby",
    listUrl: (b) => `https://api.ashbyhq.com/posting-api/job-board/${enc(b)}?includeCompensation=true`,
    boardPageUrl: (b) => `https://jobs.ashbyhq.com/${enc(b)}`,
    patterns: [
      /jobs\.ashbyhq\.com\/([A-Za-z0-9._~%-]{1,200})/i,
      /api\.ashbyhq\.com\/posting-api\/job-board\/([A-Za-z0-9._~%-]{1,200})/i,
      /ashbyhq\.com\/embed\?[^"'\s<>]{0,500}?organizationHostedJobsPageName=([A-Za-z0-9._~%-]{1,200})/i,
    ],
    format: "json",
  },
  lever: {
    type: "lever",
    listUrl: (b) => `https://api.lever.co/v0/postings/${enc(b)}?mode=json`,
    boardPageUrl: (b) => `https://jobs.lever.co/${enc(b)}`,
    patterns: [
      /jobs\.(?:eu\.)?lever\.co\/([A-Za-z0-9._~%-]{1,200})/i,
      /api\.(?:eu\.)?lever\.co\/v0\/postings\/([A-Za-z0-9._~%-]{1,200})/i,
    ],
    format: "json",
  },
  greenhouse: {
    type: "greenhouse",
    listUrl: (b) => `https://boards-api.greenhouse.io/v1/boards/${enc(b)}/jobs?content=true`,
    boardPageUrl: (b) => `https://job-boards.greenhouse.io/${enc(b)}`,
    patterns: [
      /(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/(?!embed\b)([A-Za-z0-9._~%-]{1,200})/i,
      /boards-api\.greenhouse\.io\/v1\/boards\/([A-Za-z0-9._~%-]{1,200})/i,
      /greenhouse\.io\/embed\/job_board(?:\/js)?\?for=([A-Za-z0-9._~%-]{1,200})/i,
    ],
    format: "json",
  },
  workable: {
    type: "workable",
    listUrl: (b) => `https://www.workable.com/api/accounts/${enc(b)}?details=true`,
    boardPageUrl: (b) => `https://apply.workable.com/${enc(b)}/`,
    patterns: [
      /apply\.workable\.com\/(?!api\b|j\/)([A-Za-z0-9._~%-]{1,200})/i,
      /(?<![A-Za-z0-9.-])([A-Za-z0-9-]{1,63})\.workable\.com/i,
      /workable\.com\/api\/(?:v1\/widget\/)?accounts\/([A-Za-z0-9._~%-]{1,200})/i,
    ],
    format: "json",
  },
  teamtailor: {
    type: "teamtailor",
    // Teamtailor's JSON API needs a company key; the public career site publishes an RSS feed.
    // The feed documents per_page and offset; without them it shows only the first 100 jobs.
    listUrl: (b) => `https://${enc(b)}.teamtailor.com/jobs.rss?per_page=100`,
    boardPageUrl: (b) => `https://${enc(b)}.teamtailor.com/jobs`,
    patterns: [/(?<![A-Za-z0-9.-])([A-Za-z0-9-]{1,63})\.teamtailor\.com/i],
    format: "rss",
    paging: { pageSize: 100, pageUrl: (b, offset) => `https://${enc(b)}.teamtailor.com/jobs.rss?per_page=100&offset=${offset}` },
  },
  recruitee: {
    type: "recruitee",
    listUrl: (b) => `https://${enc(b)}.recruitee.com/api/offers/`,
    boardPageUrl: (b) => `https://${enc(b)}.recruitee.com/`,
    patterns: [/(?<![A-Za-z0-9.-])([A-Za-z0-9-]{1,63})\.recruitee\.com/i],
    format: "json",
  },
  personio: {
    type: "personio",
    listUrl: (b) => `https://${enc(b)}.jobs.personio.de/xml`,
    boardPageUrl: (b) => `https://${enc(b)}.jobs.personio.de/`,
    patterns: [/(?<![A-Za-z0-9.-])([A-Za-z0-9-]{1,63})\.jobs\.personio\.(?:de|com)/i],
    format: "xml",
  },
};

export const BOARD_ATS: readonly BoardAts[] = Object.keys(ATS_ENDPOINTS) as BoardAts[];
