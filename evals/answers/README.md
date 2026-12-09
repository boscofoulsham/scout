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

The gates in [`thresholds.json`](thresholds.json) were written before the first run and have not changed. CI runs each one as a markscheme case ([`../markscheme.yml`](../markscheme.yml)).

## Data

Four fictional story banks: the jobs example ([`examples/jobs/story-bank.md`](../../examples/jobs/story-bank.md)), sales ([`bank-sales.md`](bank-sales.md)), operations ([`bank-ops.md`](bank-ops.md), test only) and teaching ([`bank-teaching.md`](bank-teaching.md), test only). Between them they use prose, bullets and numbered lists. Every case was labelled by hand before its first run.

- [`dev.json`](dev.json): 40 cases. The matching rules were tuned against these. The last 6 came from an independent reviewer's reports, so they count as seen.
- [`test.json`](test.json): 59 cases, held out. The first 35 were written before any tuning. The other 24 (a new teaching bank and 11 harder questions about views and plans) were added before the third round of changes was first run. The gates apply to this split.

## Results

| Run | Split | story | abstain | coherence | numbers | lead |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | dev, first run | 0.783 | 0.625 | 1 | 1 | 1 |
| 2 | dev, after tuning | 0.957 | 1 | 1 | 1 | 1 |
| 2 | test, first 35 cases | 0.875 | 1 | 1 | 1 | 1 |
| 3 | dev, 40 cases | 0.958 | 0.923 | 1 | 1 | 1 |
| 3 | test, 59 cases | 0.944 | 1 | 1 | 1 | 1 |

What changed between runs:

- **Run 2:** tighter word matching, two more groups of related words (events, people development), and a single loose coincidence ("book" and "booked") no longer enough to answer.
- **Run 3**, after a review found the abstain set too easy:
  - Word endings must be real endings, so "worked" no longer meets "workflow".
  - A hit on a word most stories share counts half.
  - Questions about a view or a plan need a strong match.
  - "cut" and "lower" joined the improvement words.
  - Answers come from one story only. A second story's opening sentence was often a setup with no result.

## What it still gets wrong

The test misses from run 3 show the limit of word matching:

- "Tell us about a complex project you delivered on time" gets no draft. The warehouse story never says "project", "deliver" or "on time".
- "Have you supported a fundraise?" picks the support-queue story because of "support". The fundraising story says "round" and "investor", not "fundraise".

On dev, "using data to drive a decision" picks the reporting story over the pricing model (both are data work), and "improved data quality" drafts from the reporting story when no story is really about data quality.

An independent reviewer's own questions, run before run 3, scored lower than the eval (about 70 to 75% right). Their failures are now dev cases. Expect real questions to do somewhat worse than the test split, and use the "Matched on" line to check each pick. If your stories use the words your applications ask about, matching works well.
