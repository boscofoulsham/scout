# scout design

scout is a pipeline agent: it watches sources, turns what it finds into leads, scores them against criteria you write, and hands you one digest a day with drafts. It never sends or submits anything. A human approves every outward action.

One engine runs many pipelines. A pipeline is a YAML file (`src/config/schema.ts`): what you are looking for (roles, companies, investors, partners), where to look, how to judge, what to draft and when to follow up.

## Run, step by step

`scout run <pipeline.yml>` does this, in order (`src/run/index.ts`):

1. **Lookback.** Read `RunState`. `since` is the `startedAt` of the last run whose status is `completed`; on the very first run it is `now - lookback.first_run_days`. A run that crashed or was skipped is never used as a start point, so a missed day loses nothing. The run is recorded as `running` at start and set to `completed` only at the very end.
2. **Watchlist sync.** Config entries are merged with the cached watchlist. Companies with no cached board go through discovery (`src/watchlist`): detect the ATS from the careers URL or the careers page HTML; only as a last resort probe slug guesses, and accept one only when the endpoint answers 200 with a valid board. A search that finds nothing is not repeated on every run, because it can cost up to 20 requests: the company waits 7 days (`DISCOVERY_RETRY_DAYS` in `src/watchlist/sync.ts`) before the next search. Changing its `domain` or `careers_url` in the YAML, or running `scout watchlist discover`, searches again at once. "Could not reach" is told apart from "no board": when every URL tried failed to answer, the search says nothing about the company, so no wait is recorded and the next run searches again; when some URLs answered and none was a board, the wait starts. Signal-proposed companies wait in `pending-review` until a human approves them.
3. **Fetch.** Every source returns `{ items, signals, warnings }` and never throws (`src/sources/index.ts`). ATS boards return everything open now; feeds return entries at or after `since`. Teamtailor's feed is paged: scout asks for 100 postings at a time with the documented `per_page` and `offset` parameters and keeps going until a page comes back with fewer than 100 (`fetchAtsBoard` in `src/sources/ats/index.ts`). It reads at most 20 pages. A later page that fails, a page that repeats the last one, or a board with more than 5,000 postings leaves the board marked partial, with a warning.
4. **Normalise.** `RawItem` to `Lead` with a canonical id (`src/dedupe`): ATS type + board + posting id when there is one, else a hash of the normalised URL (scheme, `www.`, tracking parameters, trailing slash and fragment removed).
5. **Dedupe.** Incoming leads merge into known leads by canonical id (or any alias, such as the posting URL an ATS item links to) first. Then, within the same company (name key or domain key), by kind:
   - roles and company leads: normalised titles (possessives, punctuation, the company's own name and trailing places folded) must match closely, and seniority words must match exactly, so "Senior" never merges with "Junior";
   - investor and partner leads (news about an organisation): an event fingerprint of the headline and first sentence (money amounts normalised, rounds, other named parties, content words). Two items merge when they share enough of it and nothing contradicts (different amounts, rounds or named parties never merge).
   Merging unions the `sources` list, so one role reported by Ashby, an RSS feed and a CSV is one lead with three sources.
6. **Seen list.** A lead whose id or any alias is in the seen list is not surfaced again, whatever its source. A `seen.md` line written by hand without an id matches a lead by company and title.
7. **Re-verify.** Every open lead is checked each run, except leads you have rejected or withdrawn (`src/run/verify.ts`), first match wins:
   - The posting is listed on its own ATS board this run: it stays open.
   - Its ATS board was read in full this run and no longer lists it: it is closed with the date. The board is the authority, so a feed that still lists the role does not keep it open. Only a board read in full can close leads by omission (`boardAuthority` in `src/run/index.ts`): no warnings, not partial, and at least one posting listed. A partial board (over 5,000 postings, or paging cut short or failed) never closes anything. Neither does a board with any warning, or an empty one, because an outage can look like a board with no roles.
   - Any other source listed it this run: it stays open.
   - Its board failed, warned or was read only in part: it is left as it is for this run, with no URL check.
   - Anything else, including a lead on an empty board, gets an HTTP check of its posting URL, at most 50 per run (`DEFAULT_MAX_HTTP_CHECKS`), the lead verified longest ago first (a lead never checked goes before any other); the rest wait for the next run. A 404 or 410 closes it. A page that says "no longer accepting applications", "this job is no longer available", "position has been filled" or "job not found" closes it. A redirect to a generic listing page (a path and query with no posting id in them) closes it only when the page no longer mentions the role's title. Any other status, and any network error, leave the status unchanged.
8. **Extract** (`src/extract`): pay range, currency and period, equity, years of experience asked, workplace, office days per week, company stage, headcount. Each field carries the verbatim snippet that justifies it, or null. Deterministic: no model.
9. **Score** (`src/score`): see Scoring below. Deterministic rules first; an optional model can adjust the score by a bounded amount.
10. **Draft** (`src/draft`) for the classifications the pipeline asks for, with copy checks.
11. **Digest** (`src/digest`): one ranked markdown digest. Warnings from sources that failed go in a `Source problems` section (the first 10, then a count), and the summary line counts them, so a failed source never looks like a quiet day. A second run on the same day writes `<date>-2.md` beside the first. Instant notifications only for leads at or above `notify.instant_above`.
12. **Save** state (`src/memory`) and mark the run `completed`. The save re-reads `leads.json`, the watchlist and the seen list first, so a stage change, draft or approval made by the CLI or MCP while a run is going is kept.

## Scoring

Rules come in three kinds: `must`, `exclude` and `prefer`. Each has a condition (`Condition` in `src/config/schema.ts`). Phrase matching is case-insensitive on word boundaries. A condition on an extraction field whose value is null uses its `missing` setting (default `fail`).

- `value`: the sum of `weight` for matched prefer rules divided by the sum of all prefer weights, times 100, rounded. With no prefer rules, the value is 100.
- Classification, in this order:
  1. any `exclude` rule matched: **reject** (reason names the rule and quotes the match);
  2. two or more hard `must` rules failed: **reject**;
  3. exactly one hard `must` failed: **near-miss** if value >= `thresholds.near_miss`, else **reject**; the reason names the failed rule;
  4. all hard musts passed: value >= `fit` is **fit**, value >= `stretch` is **stretch**, otherwise **reject** ("weak match");
  5. a failed `soft` must caps a fit at **stretch** (it never makes a lead a near-miss on its own).
- The digest summary line names the deciding rule, for example `near-miss: fails must "london-or-remote" (location: Berlin)`.

These definitions are what the eval labels mean too:

| Label | Plain meaning |
|---|---|
| fit | Meets every must-have, hits no exclusion, and is strong on the preferences. Act on it today. |
| stretch | Meets every hard must-have and hits no exclusion, but is weaker on preferences or misses a soft must-have. Worth a look. |
| near-miss | Relevant, hits no exclusion, but fails exactly one hard must-have. Logged with that reason, so tuning can learn from it. |
| reject | Hits an exclusion, fails two or more must-haves, or is a weak or irrelevant match. |

## State and memory

State lives in one folder per pipeline (default `.scout/<pipeline>/`, set with `--state`). It is plain files you can read and commit:

- `leads.json`: the full lead records (machine state, sorted by id with sorted keys, so a diff shows only what changed; open leads change on every run because `lastSeenAt` and `lastVerifiedAt` move). It keeps every lead ever seen, closed and rejected ones included, so it grows with your search; nothing prunes it yet. `runs.json`, `watchlist.json` and `seen.json` hold the rest of the machine state; `seen.md` is the authority for the seen list, so a line you add or delete by hand there is honoured.
- `seen.md`, `near-misses.md`, `pipeline.md` (stages), `runs.md`, `watchlist.md`: the same facts as readable markdown in mcp-commonplace format: YAML frontmatter, then one fact per line with a provenance tag and date, e.g. `- [observed] applied: Product Analyst at Kestrel Health (ashby:kestrel-health-demo:4411) <!-- by:scout at:2026-12-09 -->`. Point `--state` at a folder inside an mcp-commonplace memory repository and your agents can search it like any other memory.
- `digests/YYYY-MM-DD.md`: one digest per run; a second run the same day writes `YYYY-MM-DD-2.md`.

## Interfaces between modules

`src/types.ts` holds every shared type. Each module has one entry file with fixed signatures:

| Module | Entry | Exports |
|---|---|---|
| util | `src/util/text.ts` | `htmlToText`, `decodeEntities`, `tidy`, `escapeRegExp`, `foldForMatch`, `clip` |
| config | `src/config/load.ts`, `schema.ts` | `loadPipeline`, `parsePipeline`, `ConfigError`, `PipelineSchema` and types |
| http | `src/http/index.ts` | `liveHttp`, `replayHttp`, `recordingHttp`, `fakeHttp`, `fixtureKey` |
| model | `src/model/index.ts` | `modelFromEnv` (null without a key) |
| sources | `src/sources/index.ts` | `buildSource` |
| ATS adapters | `src/sources/ats/index.ts`, `endpoints.ts`, `render.ts` | `fetchAtsBoard`, `parseAtsResponse`, `renderAtsResponse`, `ATS_ENDPOINTS` |
| feeds | `src/sources/rss/index.ts`, `funding.ts`, `render.ts` | `parseFeed`, `fetchFeed`, `parseFundingHeadline`, `fetchFundingSignals`, `renderFeed` |
| import, careers page | `src/sources/import/index.ts`, `src/sources/careers-page.ts` | `parseCsv`, `readImport`, `fetchCareersPage`, `parseCareersHtml` |
| watchlist | `src/watchlist/index.ts` | `detectAts`, `discoverBoard`, `syncWatchlist`, `proposeFromSignals` |
| extract | `src/extract/index.ts` | `extract` |
| score | `src/score/index.ts` | `evalCondition`, `scoreLead`, `scoreWithModel` |
| dedupe | `src/dedupe/index.ts` | `companyKey`, `canonicalId`, `normalise`, `dedupe` |
| run | `src/run/index.ts` | `computeSince`, `runPipeline` |
| memory | `src/memory/index.ts` | `fileStore` |
| stages | `src/pipeline/index.ts` | `setStage`, `dueFollowUps` |
| draft | `src/draft/index.ts` | `copyChecks`, `draftFor`, `followUpDraft` |
| digest | `src/digest/index.ts` | `buildDigest`, `renderDigestMarkdown` |
| notify | `src/notify/index.ts` | `notify` |
| mcp | `src/mcp/index.ts` | `createScoutMcpServer` |
| learn | `src/learn/index.ts` | `insights`, `renderInsights`, `tune` |
| cli | `src/cli.ts`, `src/commands/*` | the `scout` command |

## Fictional data rules

Everything in this repository is made up. Example company domains use the reserved `.example` top-level domain (RFC 2606), e.g. `kestrelhealth.example`. Example ATS board slugs end in `-demo`. People are named like `Alex Example`. No real company someone has applied to, no real person and no personal detail ever goes in the repository; `scripts/check-denylist.ts` scans tracked files against a private list of terms to enforce it. The list is never committed: it comes from the repository secret `SCOUT_DENYLIST` in CI, or from a git-ignored `.denylist` file in your working copy.

## Evals

Written before the features (`evals/`). About 200 labelled fictional leads across the four example pipelines, written without access to `src/score` or `src/extract`. Each line of `evals/data/<pipeline>/{dev,test}.jsonl` is:

```json
{"case":"jobs-017","item":{ "...": "a RawItem" },"gold":{"label":"near-miss","reason":"asks for 5 days in the office","fields":{"payMin":55000,"payMax":65000,"payCurrency":"GBP","payPeriod":"year","equity":true,"yearsExperience":2,"workplace":"onsite","officeDaysPerWeek":5,"companyStage":"seed","headcount":null},"dupGroup":null}}
```

All ten `fields` are present; `null` means the text does not state it. Items sharing a `dupGroup` are the same opportunity reported differently. Scenario tests cover a skipped run (lookback must reach back to the last completed run) and closed roles. Metrics: fit precision and recall, per-field extraction accuracy, dedupe pairwise precision and recall, lookback correctness, closed-role detection, and copy-check pass rate on drafts. Tune on `dev`; the README reports `test`.
