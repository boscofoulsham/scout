# Eval: `scout answer`

Checks the story-bank answers from [`src/draft/answer.ts`](../../src/draft/answer.ts). Deterministic, no API key, under a second.

```
node evals/answers/run.ts              # held-out test split, every case and gate
node evals/answers/run.ts --split dev  # the dev split, the only one looked at while tuning
```

## What it measures

| Gate | Minimum | Meaning |
| --- | --- | --- |
| `story_accuracy` | 0.85 | Answerable questions whose story is the one a careful person would answer from |
| `abstain_accuracy` | 0.9 | Questions no story fits that correctly get no draft: logistics ("When can you start?") and views or plans ("What is your leadership style?", "How would you approach your first 30 days?") |
| `coherence` | 1 | Drafts that are consecutive sentences of one story, starting with one that stands alone, so no "it" or "those" points at the wrong thing |
| `numbers_traceable` | 1 | Drafts whose every figure appears in the story bank |
| `lead_keeps_question` | 1 | With a distracting lead attached, the question's own words still pick the story |
| `verbatim` | 1 | Drafts whose every sentence is in the bank word for word, allowing only list markers removed and a full stop added where an item ends, so a wrapped line or an "e.g." can never produce a rewritten or cut sentence |

The gates in [`thresholds.json`](thresholds.json) were written before the first run and have not changed. `verbatim` was added in round 4, before that round's first run. CI runs each one as a markscheme case ([`../markscheme.yml`](../markscheme.yml)).

## Data

Eight fictional story banks. Dev: the jobs example ([`examples/jobs/story-bank.md`](../../examples/jobs/story-bank.md)), sales ([`bank-sales.md`](bank-sales.md)), charity ([`bank-charity.md`](bank-charity.md)) and nursing ([`bank-nursing.md`](bank-nursing.md)). Test only: operations ([`bank-ops.md`](bank-ops.md)), teaching ([`bank-teaching.md`](bank-teaching.md)), research ([`bank-research.md`](bank-research.md)) and hospitality ([`bank-hospitality.md`](bank-hospitality.md)). The test split also uses the jobs and sales banks. Between them they use prose, bullets, numbered lists, wrapped list lines, abbreviations ("e.g.", "Dr.", "i.e.") and short plurals. Every case was labelled by hand before its first run.

- [`dev.json`](dev.json): 53 cases. The matching rules were tuned against these. Cases from 35 on came from independent reviewers' reports (and their banks), so they count as seen.
- [`test.json`](test.json): 83 cases, held out. Each batch was written before the round of changes it tests was first run: 35 before any tuning, 24 in round 3 (teaching bank, view and plan questions), 24 in round 4 (research and hospitality banks, views asked in new ways). The gates apply to this split.

## Results

| Run | Split | story | abstain | coherence | numbers | lead |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | dev, first run | 0.783 | 0.625 | 1 | 1 | 1 |
| 2 | dev, after tuning | 0.957 | 1 | 1 | 1 | 1 |
| 2 | test, first 35 cases | 0.875 | 1 | 1 | 1 | 1 |
| 3 | dev, 40 cases | 0.958 | 0.923 | 1 | 1 | 1 |
| 3 | test, 59 cases | 0.944 | 1 | 1 | 1 | 1 |
| 4 | dev, 53 cases | 0.969 | 0.944 | 1 | 1 | 1 |
| 4 | test, 83 cases | 0.941 | 1 | 1 | 1 | 1 |

`verbatim` scored 1 on the round-4 test run. On dev, before the round-4 parser fix, it caught two drafts that cut a wrapped list item in half (0.925).

What changed between runs:

- **Run 2:** tighter word matching, two more groups of related words (events, people development), and a single loose coincidence ("book" and "booked") no longer enough to answer.
- **Run 3**, after a review found the abstain set too easy:
  - Word endings must be real endings, so "worked" no longer meets "workflow".
  - A hit on a word most stories share counts half.
  - Questions about a view or a plan need a strong match.
  - "cut" and "lower" joined the improvement words.
  - Answers come from one story only. A second story's opening sentence was often a setup with no result.
- **Run 4**, after a review found text being changed and views slipping through:
  - A wrapped list line joins its item, and a list item can hold several sentences, so nothing is cut or gets an extra full stop mid-sentence.
  - Sentences do not end at "e.g.", "Dr.", an initial, or before a lower-case word.
  - A short word's plural counts as the same word ("donor", "donors").
  - Views, habits and plans are recognised by how the question is framed ("How do you...", "Why do you...", "What would you...", with no "Have you", "a time" or "an example"), not only by a list of phrases.
  - On equal scores, the story with more of the question's own words wins over one with only related words.
  - "Matched on" lists only words in the title or the drafted sentences.

## What it still gets wrong

The test misses from run 4 show the limit of word matching:

- "Tell us about a complex project you delivered on time" gets no draft. The warehouse story never says "project", "deliver" or "on time".
- "Have you supported a fundraise?" picks the support-queue story because of "support". The fundraising story says "round" and "investor", not "fundraise".
- "How have you supported the development of junior researchers?" picks lab automation over student supervision, again through "support" and "researchers".

On dev, "using data to drive a decision" picks the reporting story over the pricing model (both are data work), and "improved data quality" drafts from the reporting story when no story is really about data quality.

Independent reviewers' own questions scored lower than the eval: about 70 to 75% right before run 3, and about 60% (16 of 27, on banks written in other styles) before run 4. Their failures are now dev cases. Expect real questions to do somewhat worse than the test split, and use the "Matched on" line to check each pick. If your stories use the words your applications ask about, matching works well.
