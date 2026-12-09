# Changelog

## v1.0.0 (9 December 2026)

First release.

- Pipelines as YAML: criteria (must, exclude, prefer), sources, watchlist, signals, stages, drafts, digest, notifications and follow-ups, validated with clear errors.
- Sources: Ashby, Lever, Greenhouse, Workable, Teamtailor (with paging), Recruitee and Personio public boards; careers pages (schema.org JobPosting, then job links); RSS and Atom; funding news as signals or investor leads; CSV and JSON import. Record and replay for every source.
- Watchlist with ATS discovery: detect the board from the careers page first, verify any guessed board against the vendor's endpoint, back off for 7 days when nothing is found.
- Each run: lookback from the last completed run, cross-source dedupe (canonical ids, title matching, event fingerprints for news), re-verification that only trusts fully read boards, extraction with an evidence snippet per field, rules-first scoring, drafts, one ranked digest with source problems shown.
- State as readable markdown in mcp-commonplace format plus JSON; the seen list in `seen.md` is the authority, and decisions made during a run survive its save.
- Stages, follow-up nudges, `scout insights` (Wilson intervals) and `scout tune` (a YAML diff you accept).
- MCP server over stdio and HTTP with seven tools; fetched text is fenced as untrusted data.
- Scheduling: a composite GitHub Action and cron/launchd examples.
- Evals: 200 labelled fictional leads, pre-registered gates plus regression floors, multi-run scenarios, a weekly live smoke test against each vendor's own board, and a measured comparison of the optional model nudge (it made results worse, so it is off by default).
