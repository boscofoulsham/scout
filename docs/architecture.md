# Architecture

This is the map. [DESIGN.md](DESIGN.md) is the specification: the run step by step, the scoring rules and the eval definitions. Read this first to find your way around, then DESIGN.md for the rules.

scout is about 11,000 lines of TypeScript in `src/` (91 `.ts` files, counted with `find src -name '*.ts'`, plus the starter templates for `scout init`) with four runtime dependencies (`yaml`, `zod`, `fast-xml-parser`, `@modelcontextprotocol/sdk`). It runs directly under Node 22.18 or newer using type stripping, so there is no build step and no `dist/`.

## Module map

| Module | Entry | Responsibility |
|---|---|---|
| config | `src/config/load.ts`, `schema.ts` | Reads a pipeline YAML file and validates it with zod. Unknown keys are errors. |
| http | `src/http/index.ts`, `address.ts` | Every network call goes through one `HttpClient`. `liveHttp` identifies itself, waits one second between requests to a host, times out at 20 seconds and refuses bodies over 5 MB. `address.ts` decides which addresses a request may reach. `recordingHttp` and `replayHttp` capture and serve fixtures. `fakeHttp` is for tests. |
| sources | `src/sources/index.ts` | `buildSource` turns one source block of the YAML into a `Source`. Adapters return warnings instead of throwing. |
| ATS adapters | `src/sources/ats/` | One parser and one renderer per vendor (Ashby, Lever, Greenhouse, Workable, Teamtailor, Recruitee, Personio). `index.ts` fetches a board, following Teamtailor's pages, and marks a board `partial` when it was cut short. `endpoints.ts` is the single table of public endpoints. `shared.ts` and `xml.ts` hold what the parsers share. |
| feeds | `src/sources/rss/` | RSS and Atom parsing, and the funding-headline parser that turns "X raises 4m seed" into a `Signal`. |
| import, careers page | `src/sources/import/`, `src/sources/careers-page.ts` | CSV and JSON files you keep yourself, and a single careers page read through schema.org `JobPosting` data or job links. `html-scan.ts` and `xml-declarations.ts` are the bounded scanners they and the ATS parsers use on untrusted markup. |
| watchlist | `src/watchlist/` | Finds a company's job board (`discover.ts`, with `detect.ts` reading the vendor from a URL and `careers.ts` judging whether a page lists jobs itself), checks that a response looks like the vendor's board (`shape.ts`), merges config with the cached list and holds the 7 day wait between failed searches (`sync.ts`), proposes companies from signals (`propose.ts`). |
| dedupe | `src/dedupe/` | Canonical ids, company keys, title and event matching. Merges leads that are the same opportunity. |
| run | `src/run/index.ts`, `verify.ts` | The orchestrator: lookback, watchlist sync, fetch, normalise, dedupe, seen list, re-verify, extract, score, draft, digest, save. `verify.ts` decides whether an open lead is still live. |
| extract | `src/extract/` | Pay, equity, years of experience, workplace, office days, company stage, headcount. Each field carries the snippet it came from. No model. |
| score | `src/score/` | Evaluates `must`, `exclude` and `prefer` rules and classifies. `model.ts` is the optional, bounded model step. |
| draft | `src/draft/` | Deterministic templates plus copy checks (banned words, length, placeholders). No model. |
| digest | `src/digest/` | Builds the ranked digest and renders it as escaped markdown. |
| notify | `src/notify/` | Sends the digest and instant alerts to the channels a pipeline lists: stdout, file, webhook, GitHub issue. |
| memory | `src/memory/` | The file store. Reads and writes the state folder. |
| pipeline (stages) | `src/pipeline/index.ts` | Stage changes and which follow-ups are due. |
| learn | `src/learn/` | `insights` (reply rates with Wilson 95% intervals) and `tune` (proposed criteria changes as a diff; `yaml-edit.ts` splices the file text so other lines stay as they are). |
| mcp | `src/mcp/` | The MCP server: seven tools over the state folder, stdio or HTTP. |
| model | `src/model/index.ts` | `modelFromEnv`: a client for the Anthropic Messages API, or `null` without `ANTHROPIC_API_KEY`. |
| cli | `src/cli.ts`, `src/commands/` | The `scout` command. `commands/templates/` holds the starter files `scout init` writes. Exit codes: 0 done, 1 failed, 2 bad arguments or invalid pipeline. |
| util | `src/util/` | Text helpers (`htmlToText`, `tidy`, `escapeRegExp`, `clip`) and the short hex handles that commands take. |

Outside `src/`: `evals/` (labelled data, the runner and the gates), `examples/` (four pipelines with recorded fixtures), `scripts/` (fixture builder, denylist check), `templates/source-adapter/` (a working example adapter), `action.yml` (the GitHub Action).

## Data flow

```mermaid
flowchart LR
  Y[pipeline.yml] --> W[watchlist sync]
  W --> F[fetch sources]
  F --> N[normalise to leads]
  N --> D[dedupe]
  D --> S{seen list}
  S -->|new| V[re-verify open leads]
  S -->|already seen| X[dropped]
  V --> E[extract fields]
  E --> R[score]
  R --> P[draft]
  P --> G[digest]
  G --> T[(state folder)]
  G --> O[notify]
```

A run is recorded as `running` when it starts and `completed` only after the state is saved. The next run's lookback starts at the last `completed` run, so a crash, a timeout or a dropped scheduled run never creates a gap.

## State

One folder per pipeline, `<state>/<pipeline-name>/`. Plain files, safe to commit.

| File | What it holds |
|---|---|
| `leads.json` | Every lead record: sources, extracted fields with evidence, score and reasons, stage history, drafts. Sorted with stable key order so diffs are small. |
| `runs.json` | Run records. `lastCompletedRunStartedAt` here is the lookback anchor. |
| `watchlist.json` | The watchlist with discovered boards, review status and when a search last found nothing (the 7 day wait). |
| `seen.json` | Extra detail for the seen list (aliases, full timestamps). |
| `seen.md` | The seen list as readable markdown. This file is the authority: a line you add or delete by hand counts, and a line without an id matches a lead by company and title. |
| `near-misses.md`, `pipeline.md`, `runs.md`, `watchlist.md` | The same facts in readable form, one fact per line, with a provenance tag and date, in the frontmatter-plus-bullets format used by mcp-commonplace. |
| `digests/YYYY-MM-DD.md` | One digest per run (`-2`, `-3` for later runs the same day). |

Writes are atomic (write to a temporary file, then rename) so a killed run cannot leave half a file. A run's final save re-reads `leads.json`, the watchlist and the seen list, so a stage change, draft or approval made by the CLI or MCP while the run was going is kept. A state file that is not the shape scout expects stops the run with the file name instead of being overwritten.

## Contracts

`src/types.ts` holds every type that crosses a module boundary. The ones to know:

- `RawItem`: what a source returned, before normalisation. Adapters produce these.
- `Lead`: the unit everything downstream works on. One opportunity, possibly reported by several `sources`. Its `id` is canonical and stable across runs.
- `Extraction`: ten fields, each an `Evidence<T>` (`value` and the verbatim `evidence` snippet, or both null).
- `Score`: value 0 to 100, a `Classification` (fit, stretch, near-miss, reject), a one-line summary naming the deciding rule, the per-rule results and whether a model adjusted it.
- `Signal`: a public event that makes a company worth watching, such as a funding round.
- `Store`, `HttpClient`, `ModelClient`, `Source`: the interfaces that are injected so tests and replay are deterministic. Nothing reads the clock or the network except through `RunContext`.
- `src/config/schema.ts` is the other contract: the pipeline YAML, as zod schemas.

## Threat model for untrusted input

Three things arrive from outside and are never trusted: web content (job boards, careers pages, feeds), local files you point scout at, and model output. The pipeline YAML is yours and is trusted, but it is still validated.

| Input | What could go wrong | What scout does |
|---|---|---|
| Job and feed text (HTML) | Script, markup or prompt-injection text in a description | `htmlToText` drops script, style and comments, removes tags, decodes entities, caps length (a comment or script with no end, or a tag over 2,000 characters, is left in as text, which is still only data). Text is data: it is matched by phrase, never evaluated, and never decides control flow beyond the documented parsing. |
| XML feeds and boards | Entity expansion, external entities | Any `ENTITY` declaration or internal `DOCTYPE` subset is refused before parsing (a feed may keep one external-only `DOCTYPE`, as old RSS 0.91 feeds do). Declarations inside CDATA or comments are ignored, so a job description quoting `<!DOCTYPE html>` does not break a board. |
| Hostile HTML | Patterns that take minutes on a crafted page and stall a scheduled run | Pages are scanned with forward-only searches (`src/sources/html-scan.ts`), only the first 1 MB is read, and every pattern over fetched text has bounded quantifiers. Tests time 1 MB adversarial inputs. |
| Control characters | Terminal escape sequences, bidi tricks, a line separator that splits one memory line into two | `tidy` strips control and bidi characters from every fetched string; memory lines and CLI output strip them again. |
| Phrases in criteria, text from leads | Regular expression injection | Phrase matching escapes the phrase (`escapeRegExp`) and anchors on word boundaries. A `regex` condition is a rule you wrote in your own YAML; its pattern is checked at load time and the text it sees is capped. |
| Links | `javascript:` and similar | Digest links are built only for `http(s)` URLs and have parentheses, backticks, angle brackets, pipes and whitespace percent-encoded. Slack output rebuilds links from the same pattern. |
| Titles and summaries in the digest | Markdown, HTML or comment injection | Every fetched string is flattened to one line, stripped of control characters, and escaped. A leading list marker is escaped so text cannot start a list. Draft quotes cannot form links, HTML or code. |
| Responses and feeds | Huge bodies, slow servers, hammering a host, redirects into your network | Bodies are streamed and cut off at 5 MB (a larger `content-length` is refused before reading), one 20 second timeout covers redirects and body, one request per second per host, a `scout/<version>` user agent that links to this repository. Redirects are followed by hand (at most 5), caller headers are dropped when the origin changes, and private, loopback, link-local and carrier-grade NAT addresses are refused unless you set `SCOUT_ALLOW_PRIVATE_NETWORK=1`. The address check resolves names before the request, so a DNS answer that changes between the check and the connection is not caught. Boards are capped at 5,000 postings (a board cut short never closes leads), careers pages at 500, imports at 10,000 rows and 20 MB. |
| CSV and JSON imports | Reading files outside your folder | The path is resolved, symlinks are followed, and anything outside the pipeline's folder is refused. |
| Model output (optional scoring) | A posting that tells the model to score it 100, or output that is not JSON | Lead text goes into the prompt only inside `<untrusted_lead_data>` tags; copies of those tags inside the text are removed; the system prompt says to treat the block as data. The reply is parsed as JSON data, the adjustment is clamped to `max_adjust` (default 15 points), and the reason is flattened and clipped before it reaches a digest. A reply that does not parse is ignored and the rules score stands. |
| Anything an agent reads over MCP | A lead whose text tells the agent to do something | Every lead-bearing tool result puts the fetched text inside one `<lead_data id="...">` block with a fresh random id per call, neutralises any copy of the tag inside it, and repeats a notice after the block. No tool sends or submits anything; the write tools change scout's own state only. |
| Commands in the digest | A company name like `$(...)` pasted into a shell | Commands print hex handles (`scout approve 3f9a2c1`, `scout watchlist approve 4835deb`), never fetched text. |
| Recording fixtures | A webhook URL or a model prompt written to disk | `--record` records source fetches only; recording refuses anything but GET. |
| MCP over HTTP | Anyone on the network calling the tools | Default bind is `127.0.0.1` and foreign `Host` headers are refused (DNS rebinding). Any other address needs `SCOUT_MCP_TOKEN` or the server will not start. Bodies over 1 MB are refused. |
| State paths | A pipeline name or digest folder that escapes the state folder | Pipeline names must match a strict pattern; the digest folder must be one plain folder name. |
| Secrets | Webhook URLs or API keys in a repository | A webhook channel names an environment variable (`url_env`), never the URL. Keys come from the environment. `.gitignore` and the denylist check are there to catch mistakes. |

What this does not cover: a hostile site can still put misleading but well-formed text in a posting (a fake salary, a wrong location). scout will extract and score what the text says. The evidence snippet for every extracted field is there so you can see it.
