# Eval: `scout answer`

Checks the story-bank answers from [`src/draft/answer.ts`](../../src/draft/answer.ts). Deterministic, no API key, under a second.

```
node evals/answers/run.ts              # held-out test split, every case and gate
node evals/answers/run.ts --split dev  # the dev split, the only one looked at while tuning
```

## What it measures

| Gate | Minimum | Meaning |
| --- | --- | --- |
| `story_accuracy` | 0.85 | Answerable questions whose first story is the one a careful person would answer from |
| `abstain_accuracy` | 0.9 | Unrelated questions ("When can you start?") that correctly get no draft |
| `coherence` | 1 | Drafts where every sentence follows the ones it leans on, within one story, so no "it" or "those" points at the wrong thing |
| `numbers_traceable` | 1 | Drafts whose every figure appears in the story bank |
| `lead_keeps_question` | 1 | With a distracting lead attached, the question's own words still pick the story |

The gates in [`thresholds.json`](thresholds.json) were written before the first run and have not changed. CI runs each one as a markscheme case ([`../markscheme.yml`](../markscheme.yml)).

## Data

Three fictional story banks: the jobs example ([`examples/jobs/story-bank.md`](../../examples/jobs/story-bank.md)), a sales one ([`bank-sales.md`](bank-sales.md)) and an operations one ([`bank-ops.md`](bank-ops.md), test split only). Between them they use prose, bullets and numbered lists. Each case was labelled by hand before its split was first run.

- [`dev.json`](dev.json): 34 cases. The matching rules were tuned against these.
- [`test.json`](test.json): 35 cases, written before any tuning and held out. The gates apply to this split.

## Results

| Split | story | abstain | coherence | numbers | lead |
| --- | --- | --- | --- | --- | --- |
| dev, first run | 0.783 | 0.625 | 1 | 1 | 1 |
| dev, after tuning | 0.957 | 1 | 1 | 1 | 1 |
| test (held out) | 0.875 | 1 | 1 | 1 | 1 |

The first dev run failed two gates. Tuning on dev tightened the word matching ("work" no longer meets "workflow"), added two groups of related words (events, people development) and made a single loose coincidence too weak to answer on its own. The test split was first run after that tuning. A later fix, prompted by a unit test (one related word was being counted once for each question word that shared its group), was re-checked on both splits and changed nothing on either.

## What it still gets wrong

The three test misses show the limit of word matching:

- "Tell us about a complex project you delivered on time" gets no draft. The warehouse story never uses the words "project", "deliver" or "on time".
- "Have you supported a fundraise?" picks the support-queue story because of the word "support". The fundraising story says "round" and "investor", not "fundraise".
- "How have you cut response times?" gets no draft. The story says "first reply time fell", and scout does not treat "response" as related to "reply" or "cut" as related to "fell".

If your stories use the words your applications ask about, matching works well. If they don't, add those words to the story or rephrase the question.
