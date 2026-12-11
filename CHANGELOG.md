# Changelog

## Unreleased

Optional extras; nothing changes for existing pipelines.

- `scout answer`: suggests a story from your own story bank (`story_bank:` in the pipeline) and copies consecutive sentences from it word for word: as many as fit the word limit, always including one that matches, and preferring, among runs that fit, one with the question's own words and then one ending on the result (so at a tight limit the result can be left out). It never writes new text: each sentence is the user's text as markdown would show it (no emphasis marks, list markers, STAR labels or link addresses), plus a missing full stop. The bank is read as markdown (CommonMark with GitHub tables and strikethrough, with listed departures), and only paragraphs and list items are drafted from, so quotes, tables, code, HTML, images, footnotes and struck-through text are left out. Private notes come out first: comments (`<!-- -->`, `%% %%`) wherever they run, and `<details>` and raw HTML blocks up to their closing tag; a comment that never closes runs to the next story. Notes name any story a comment hides, any story where a comment never closes, and any story left with nothing to draft from. It names the words that matched, lists up to two other stories that matched, and `--story` drafts from the one you choose. Questions that match nothing, questions about a view, habit or plan without two of their words in a story, and questions about your own hard moments get no draft, except a failure, mistake or setback question when a story is titled as one and mentions everything else the question names (otherwise the message names the missing words). A lead can break ties but never overrides the question. Measured by a new eval ([`evals/answers`](evals/answers)) with fourteen gates on two splits kept out of tuning: on 215 questions (sharing two banks with the tuning set) the suggestion is right 0.914 of the time, the right story is suggested or listed 0.957 of the time and 68 of 72 questions no story fits get no draft; on 26 questions written in round 14 (re-run every round since) every gate scored 1. Both splits have been read during tuning, so they are weaker checks than unseen questions. A mutation run breaks each of 369 listed rules in the drafter and the command in turn, and CI requires every break to be caught. Independent reviewers' own questions scored lower (59 to 100% right first time; 75 to 100% of their trick questions refused).
- `docs/browser-assist.md`: how to pre-fill an application form with a browser agent, with you checking every field and pressing submit.
- `skills/scout-review`: a Claude Agent Skill that walks the digest and follow-ups one lead at a time over MCP and records a decision only on your explicit answer.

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
