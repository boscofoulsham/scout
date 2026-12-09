// Shared types for scout: every module imports its types from here.
//
// Runs under Node >= 22.18 with native type stripping, so only erasable TypeScript is allowed
// (no enums, no namespaces, no parameter properties).

/** What a pipeline tracks. Jobs track roles; the others track organisations. */
export type LeadKind = "role" | "company" | "investor" | "partner";

/** One item exactly as a source returned it, before normalisation. */
export interface RawItem {
  /** Id of the source in the pipeline YAML, e.g. "acme-ashby" or "funding-rss". */
  sourceId: string;
  /** Adapter type, e.g. "ashby", "lever", "greenhouse", "workable", "careers-page", "rss", "csv", "json", "funding-rss". */
  sourceType: string;
  /** Stable id inside the source (ATS posting id, RSS guid). Absent when the source has none. */
  externalId?: string;
  /** Canonical link to the item (posting page, article, profile). */
  url: string;
  /** Role title, article headline, or organisation name for company-type leads. */
  title: string;
  /** Organisation the item is about. */
  company: string;
  /** Bare domain such as "example.com", when known. */
  companyDomain?: string;
  location?: string;
  /** Plain text. Adapters strip HTML before returning. */
  description?: string;
  /** ISO 8601 timestamp when the source says the item was published or last updated. */
  postedAt?: string;
  /** ISO 8601 timestamp when scout fetched it. */
  fetchedAt: string;
  /** Source-specific structured fields (department, employment type, compensation text, round size). */
  extra?: Record<string, string | number | boolean | null>;
}

/** A link from a lead back to one source that reported it. */
export interface SourceRef {
  sourceId: string;
  sourceType: string;
  url: string;
  externalId?: string;
  firstSeenAt: string;
  lastSeenAt: string;
}

/** A value pulled out of free text, with the snippet that justifies it. */
export interface Evidence<T> {
  value: T | null;
  /** Verbatim snippet from the lead text, at most 200 characters. Null when value is null. */
  evidence: string | null;
}

export type Workplace = "remote" | "hybrid" | "onsite";
export type PayPeriod = "year" | "month" | "day" | "hour";
export type CompanyStage =
  | "pre-seed"
  | "seed"
  | "series-a"
  | "series-b"
  | "series-c-plus"
  | "public"
  | "bootstrapped";

/** Structured fields extracted from a lead's text (brief problem 8). */
export interface Extraction {
  payMin: Evidence<number>;
  payMax: Evidence<number>;
  /** ISO 4217 code: GBP, EUR, USD. */
  payCurrency: Evidence<string>;
  payPeriod: Evidence<PayPeriod>;
  equity: Evidence<boolean>;
  yearsExperience: Evidence<number>;
  workplace: Evidence<Workplace>;
  officeDaysPerWeek: Evidence<number>;
  companyStage: Evidence<CompanyStage>;
  headcount: Evidence<number>;
}
export type ExtractionField = keyof Extraction;
export const EXTRACTION_FIELDS: readonly ExtractionField[] = [
  "payMin",
  "payMax",
  "payCurrency",
  "payPeriod",
  "equity",
  "yearsExperience",
  "workplace",
  "officeDaysPerWeek",
  "companyStage",
  "headcount",
];

/** fit: worth acting on now. stretch: worth a look. near-miss: one thing wrong, logged with the reason. reject: no. */
export type Classification = "fit" | "stretch" | "near-miss" | "reject";

export interface RuleResult {
  ruleId: string;
  kind: "must" | "exclude" | "prefer";
  matched: boolean;
  /** Points this rule added (prefer rules only; 0 otherwise). */
  points: number;
  /** Human-readable reason, quoting the text that matched or naming what was missing. */
  reason: string;
}

export interface Score {
  /** 0 to 100. */
  value: number;
  classification: Classification;
  /** One line a human can read in a digest, e.g. "fails must-have 'london': location is Berlin". */
  summary: string;
  rules: RuleResult[];
  /** "rules" for deterministic scoring, "rules+model" when an optional model adjusted it. */
  method: "rules" | "rules+model";
}

export const STAGES = [
  "found",
  "approved",
  "applied",
  "replied",
  "interview",
  "offer",
  "rejected",
  "withdrawn",
] as const;
export type Stage = (typeof STAGES)[number];

export interface StageEvent {
  stage: Stage;
  at: string;
  note?: string;
}

export interface Draft {
  kind: "outreach" | "application-note" | "follow-up";
  text: string;
  wordCount: number;
  /** Copy checks that ran on the text. */
  checks: CopyCheckResult[];
  createdAt: string;
}

export interface CopyCheckResult {
  id: string;
  passed: boolean;
  detail: string;
}

/** The unit everything downstream works on: one opportunity, possibly reported by several sources. */
export interface Lead {
  /** Canonical id (see src/dedupe). Stable across runs. */
  id: string;
  pipeline: string;
  kind: LeadKind;
  title: string;
  company: string;
  /** Normalised company key used for matching ("acme" for "Acme Ltd."). */
  companyKey: string;
  companyDomain?: string;
  location?: string;
  url: string;
  description: string;
  postedAt?: string;
  firstSeenAt: string;
  lastSeenAt: string;
  lastVerifiedAt?: string;
  status: "open" | "closed" | "unknown";
  closedAt?: string;
  sources: SourceRef[];
  extraction?: Extraction;
  score?: Score;
  stage: Stage;
  stageHistory: StageEvent[];
  drafts: Draft[];
  /** Set for "warm, no role yet" company leads created from signals. */
  signal?: Signal;
  /** Source-specific fields from the first source (department, compensation text, round), readable as extra.<key> in criteria. */
  extra?: Record<string, string | number | boolean | null>;
}

/** A public signal that a company is worth watching (funding round, new office, launch). */
export interface Signal {
  id: string;
  kind: "funding" | "hiring" | "launch" | "other";
  company: string;
  companyDomain?: string;
  headline: string;
  url: string;
  sourceId: string;
  at: string;
  /** Parsed details when the headline states them, e.g. round "seed", amount 4000000, currency "GBP". */
  details?: Record<string, string | number>;
}

export type AtsType =
  | "ashby"
  | "lever"
  | "greenhouse"
  | "workable"
  | "teamtailor"
  | "recruitee"
  | "personio"
  | "careers-page";

/** A company on the watchlist, with its discovered board. */
export interface WatchCompany {
  name: string;
  domain?: string;
  careersUrl?: string;
  ats?: AtsType;
  /** Board id or slug inside the ATS. */
  boardId?: string;
  /** "config" when listed in the YAML, "signal" when a signal proposed it. */
  origin: "config" | "signal";
  /** For signal-added companies: why, and from where. Needs human review before polling counts. */
  reason?: string;
  status: "active" | "pending-review" | "rejected";
  discoveredAt?: string;
  /** When board discovery last ran to a conclusion for this company. A company with no board is retried at most once a week. */
  lastDiscoveryAt?: string;
  lastPolledAt?: string;
}

/** One entry of the seen list: anything already surfaced or decided, so it is never shown twice. */
export interface SeenEntry {
  leadId: string;
  /** Extra keys that also count as seen (other canonical ids, fuzzy keys). */
  aliases: string[];
  outcome: "surfaced" | "approved" | "applied" | "rejected" | "near-miss" | "logged";
  reason?: string;
  at: string;
  /** Shown in seen.md; optional so hand-written and older entries still load. */
  title?: string;
  company?: string;
}

export interface RunRecord {
  runId: string;
  pipeline: string;
  startedAt: string;
  finishedAt?: string;
  status: "running" | "completed" | "failed";
  /** The lookback start this run used (last completed run's start, or the first-run default). */
  since: string;
  counts?: Record<string, number>;
  error?: string;
}

export interface RunState {
  pipeline: string;
  /** startedAt of the most recent run with status "completed". Next run fetches from here. */
  lastCompletedRunStartedAt?: string;
  runs: RunRecord[];
}

export interface ReviewItem {
  leadId: string;
  title: string;
  company: string;
  url: string;
  classification: Classification;
  score: number;
  summary: string;
  draft?: string;
}

export interface FollowUp {
  leadId: string;
  title: string;
  company: string;
  stage: Stage;
  quietDays: number;
  draft: string;
}

export interface Digest {
  pipeline: string;
  date: string;
  runId: string;
  newFits: ReviewItem[];
  newStretches: ReviewItem[];
  nearMisses: ReviewItem[];
  warmNoRole: ReviewItem[];
  closed: { leadId: string; title: string; company: string; closedAt: string }[];
  followUps: FollowUp[];
  pendingWatchlist: WatchCompany[];
  counts: Record<string, number>;
  /** Source problems from this run (a board that 404d, a feed that timed out), so a quiet digest is never mistaken for a quiet day. */
  warnings: string[];
  /** The pipeline's drafts.style_notes, shown once above the first draft so the person editing sees their own rules. */
  styleNotes?: string[];
}

/** Everything a pipeline run needs from the outside world, injected so tests and replay are deterministic. */
export interface RunContext {
  now: () => Date;
  http: HttpClient;
  log: (line: string) => void;
}

// ---------------------------------------------------------------------------------------------
// HTTP: every network call goes through this so sources can record and replay fixtures.

export interface HttpRequest {
  url: string;
  method?: "GET" | "POST" | "HEAD";
  headers?: Record<string, string>;
  body?: string;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
  url: string;
}

export interface HttpClient {
  request(req: HttpRequest): Promise<HttpResponse>;
}

// ---------------------------------------------------------------------------------------------
// Sources

export interface FetchOptions {
  /** Only items posted or updated at or after this instant are wanted. Sources without dates return everything. */
  since: Date;
  ctx: RunContext;
}

export interface SourceResult {
  items: RawItem[];
  /** Signals found (funding news and similar). */
  signals: Signal[];
  /** Non-fatal problems (one board 404s, a feed is malformed). A source never throws for these. */
  warnings: string[];
  /**
   * True when a board was read only in part (cut at a size cap, or a later page failed). Its items
   * are real, but a posting missing from them may just not have been read, so the run never closes
   * a lead for being absent from a partial board.
   */
  partial?: boolean;
}

export interface Source {
  id: string;
  type: string;
  fetch(opts: FetchOptions): Promise<SourceResult>;
}

/** Result of checking whether one lead is still live. */
export interface VerifyResult {
  leadId: string;
  status: "open" | "closed" | "unknown";
  checkedAt: string;
  detail: string;
}

// ---------------------------------------------------------------------------------------------
// State store (implemented in src/memory). Local folder of commonplace-format markdown + leads.json.

export interface Store {
  /** Root folder for this pipeline's state. */
  dir(pipeline: string): string;
  loadLeads(pipeline: string): Lead[];
  saveLeads(pipeline: string, leads: Lead[]): void;
  loadSeen(pipeline: string): SeenEntry[];
  /** Appends entries; an entry for a leadId already present with the same outcome is skipped. */
  addSeen(pipeline: string, entries: SeenEntry[]): void;
  loadRunState(pipeline: string): RunState;
  saveRunState(pipeline: string, state: RunState): void;
  loadWatchlist(pipeline: string): WatchCompany[];
  saveWatchlist(pipeline: string, companies: WatchCompany[]): void;
  /** Writes the dated digest markdown and returns its path. */
  writeDigest(pipeline: string, digest: Digest, markdown: string): string;
}

// ---------------------------------------------------------------------------------------------
// Optional model access. Absent (null) without ANTHROPIC_API_KEY; callers report "skipped", never fake a result.

export interface ModelClient {
  model: string;
  complete(prompt: string, opts?: { system?: string; maxTokens?: number }): Promise<string>;
}

/** What one pipeline run produced. */
export interface RunSummary {
  run: RunRecord;
  digest: Digest;
  digestPath?: string;
  newLeadIds: string[];
  closedLeadIds: string[];
  warnings: string[];
}
