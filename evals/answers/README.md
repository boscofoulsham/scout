# Eval: `scout answer`

Checks the story-bank answers from [`src/draft/answer.ts`](../../src/draft/answer.ts). Deterministic, no API key, a few seconds. Every draft is made at the example pipeline's 90-word limit, and the limit checks also try 40, 30 and 20 words.

```
node evals/answers/run.ts                # held-out test split: every gate (totals only)
node evals/answers/run.ts --split fresh  # second held-out split, written later: every gate (totals only)
node evals/answers/run.ts --split dev    # dev split, case by case: the only one used for tuning
node evals/answers/run.ts --cases        # also print each case of a held-out split
node evals/answers/mutants.ts            # break each rule of the drafter in turn; every break must be caught
```

## Gates

The minimums are in [`thresholds.json`](thresholds.json); each was set before its first run and none was lowered. CI runs every gate on the test split, and the whole fresh split, as markscheme cases ([`../markscheme.yml`](../markscheme.yml)).

| Gate | Minimum | What it checks |
| --- | --- | --- |
| `story_accuracy` | 0.85 | The suggested story is the one a careful person would answer from |
| `candidates_include` | 0.95 | The right story is suggested or listed as an alternative |
| `abstain_accuracy` | 0.9 | Questions no story fits get no draft: practical ("When can you start?"), views and plans ("your leadership style"), and the user's own hard moments ("a time you failed") |
| `lead_keeps_question` | 1 | With a distracting lead attached, the question still picks the story |
| `verbatim` | 1 | Every drafted sentence is in the bank word for word, apart from list markers, STAR labels, edge-of-word markdown and an added full stop; marks inside a word ("user_id") must survive |
| `no_markdown` | 1 | No markdown marks are left in a draft |
| `coherence` | 1 | At 90, 40, 30 and 20 words, a draft is consecutive sentences of one story and never opens mid-story on a sentence that may point back ("it", "this", "that", "Then...", "Since then..."). The eval's rule covers every opener and pronoun the drafter's does |
| `draft_has_match` | 1 | At 90 and 40 words, the draft's own text contains a matched word (fallbacks and title-only picks are left out) |
| `numbers_traceable` | 1 | Every figure in a draft is in the bank |
| `within_limit` | 1 | Drafts fit the 90-word limit |
| `tight_limit` | 1 | At 40 and 20 words, a draft fits whenever a run with a match could, and is otherwise no longer than the shortest such run |
| `fills_limit` | 1 | At four limits, a draft that fits could not take the story's next sentence without going over |
| `result_included` | 1 | A story that fits whole keeps its last sentence, usually its result |
| `result_when_fits` | 1 | At four limits, when a run with a match that ends on the result fits, the draft ends on the result |

`coherence`, `verbatim`, `no_markdown`, `tight_limit`, `fills_limit` and `result_when_fits` use their own rules, written separately from the drafter.

## Mutation testing

[`mutants.ts`](mutants.ts) breaks one rule at a time, in the drafter and in the command, 281 mutants in all, and after each break runs the answer unit tests and then the eval on the test, fresh and dev splits. A mutant is caught if anything fails or runs past three minutes. It works on a temporary copy of the repository, so the real files are never changed, and CI runs it on every push. What it covers:

- each word, opener, connective and time phrase that stops a sentence opening a draft mid-story, and the "IT" exception;
- each failure word, the rule that a failure story must mention what the question names, and the route to it;
- each word ending, the verb and plural rules, and each related-word group;
- each STAR-label, list, abbreviation, sentence-end and emphasis rule;
- each word that marks a question as a view, a hard moment, present or past tense, a hypothetical or a general question, and each failure-story title word;
- every ranking tie-break and weight, the minimum score, the number of alternatives, and every rule for choosing the run of sentences, including the early stop that keeps a long story fast;
- the command's limits on question and bank size, and how it prints titles and left-out matches.

All 281 are caught. Rules not in that list (for example each single word inside a related-word group, or the stopword list) are not covered.

## Data

Twenty-five fictional story banks in prose, bullets, numbered lists, STAR format with bold or italic labels, and stories of five to seven sentences, with wrapped list lines, abbreviations ("e.g.", "Dr.", "Ltd."), identifiers such as `customer_ref`, emphasis in every markdown form, and sentences that point back with "that" or open with "Since then", "Six months later" or "However". Each case was labelled by hand before its first run.

- [`dev.json`](dev.json): 86 cases. Tuned against, including independent reviewers' failing questions.
- [`test.json`](test.json): 180 cases on 17 banks, held out from tuning. It has been read after every round since round 1, so it is a weaker check than its name suggests.
- [`fresh.json`](fresh.json): 26 cases on 3 banks ([`fresh/`](fresh)), written in round 14 before that round's changes. It has been re-run every round since (totals only), so it too is now a weaker check than unseen questions.

## Results

| Split | story | candidates | abstain | every other gate |
| --- | --- | --- | --- | --- |
| dev, 86 cases | 0.976 | 1 | 0.927 | 1 |
| test, 180 cases | 0.922 | 0.965 | 0.952 (59 of 62) | 1 |
| fresh, 26 cases | 1 | 1 | 1 | 1 |

Questions written by independent reviewers, on banks of their own, did worse: between 60% and 93% right first time across sixteen rounds (90% in the latest), and 78% to 100% of their trick questions refused. Expect real questions to land there, and check the "Matched on" line and the alternatives.

## What it still gets wrong

- **One ordinary word can link a trick question to a real story.** "Describe a situation where you had to persuade a sceptical colleague" drafts a story through "colleagues"; "Tell us about a time you influenced a senior stakeholder" drafts one through "team" in a title. Such picks are usually flagged as weak.
- **Words the story does not use.** "Tell us about a complex project you delivered on time" gets no draft from a warehouse-move story that never says "project"; "Have you supported a fundraise?" picks the support-queue story. Acronyms under three letters ("CI", "QA") never match.
- **Near forms.** "teachers" does not meet "teach", and "response" does not meet "reply".
- **Short drafts that end on the result.** When the only run that reaches the result and fits is short (because the sentences before it point back), the draft can be just that run: "Missed first appointments fell..." with no setup. That is the rule working as designed; use `--story` with a different question, or rewrite the story so its middle sentences name things instead of saying "it" or "they".
- **Two related words can outrank one exact word.** A story that meets the question only through two words from related-word lists can be suggested ahead of one that holds the question's own word once; the second is then listed as an alternative.
- **Not measured:** in a story longer than the word limit the draft can stop before the result, and a sentence opening with a noun that points back ("The client renewed...") or a phrase scout does not list ("At the next review...") can still start a draft. "That spring" is blocked, as every sentence with "that" is.

If your stories use the words your applications ask about, are short, and name things instead of saying "that", matching works well. How each of these came to be found and fixed, round by round, is in [HISTORY.md](HISTORY.md).
