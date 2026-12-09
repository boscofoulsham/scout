# Changelog

## Unreleased

Optional extras; nothing changes for existing pipelines.

- `scout answer`: suggests a story from your own story bank (`story_bank:` in the pipeline) and copies consecutive sentences from it word for word, as many as fit the word limit, always including one that matches and ending on the result when it fits; it never writes new text, and only drops list markers, STAR labels and markdown emphasis and adds a missing full stop. It names the words that matched, lists up to two other stories that matched, and `--story` drafts from the one you choose. Questions that match nothing, questions about a view, habit or plan without two of their words in a story, and questions about your own failures or mistakes (unless a story is titled as one) get no draft. A lead can break ties but never overrides the question. Measured by a new eval ([`evals/answers`](evals/answers)) on a held-out split of 164 questions: the suggestion is right 0.913 of the time, the right story is suggested or listed 0.961 of the time, 55 of 58 questions no story fits get no draft, every story that fits whole keeps its result, every fitting draft is as long as fits, no draft opens mid-story on a sentence with "it", "this", "that" or "they", and every draft is verbatim and within the 90-word limit; every draft not picked on its title alone contains a matched word. Independent reviewers' own questions scored lower (60 to 93% right first time; 78 to 94% of their trick questions refused).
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
