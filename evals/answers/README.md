# Eval: `scout answer`

Checks the story-bank answers from [`src/draft/answer.ts`](../../src/draft/answer.ts) (with [`story-bank.ts`](../../src/draft/story-bank.ts), [`words.ts`](../../src/draft/words.ts) and [`question.ts`](../../src/draft/question.ts)). Deterministic, no API key, a few seconds. Every draft is made at the example pipeline's 90-word limit, and the limit checks also try 40, 30 and 20 words.

```
node evals/answers/run.ts                # held-out test split: every gate (totals only)
node evals/answers/run.ts --split fresh  # second held-out split, written later: every gate (totals only)
node evals/answers/run.ts --split dev    # dev split, case by case: the only one used for tuning
node evals/answers/run.ts --cases        # also print each case of a held-out split
node evals/answers/mutants.ts            # break each listed rule in turn; every listed break must be caught
```

## Gates

The minimums are in [`thresholds.json`](thresholds.json); each was set before its first run and none was lowered. CI runs every gate on the test split, and the whole fresh split, as markscheme cases ([`../markscheme.yml`](../markscheme.yml)).

| Gate | Minimum | What it checks |
| --- | --- | --- |
| `story_accuracy` | 0.85 | The suggested story is the one a careful person would answer from |
| `candidates_include` | 0.95 | The right story is suggested or listed as an alternative |
| `abstain_accuracy` | 0.9 | Questions no story fits get no draft: practical ("When can you start?"), views and plans ("your leadership style"), and the user's own hard moments ("a time you failed") |
| `lead_keeps_question` | 1 | With a distracting lead attached, the question still picks the story |
| `verbatim` | 1 | Every drafted sentence is in the bank word for word, apart from list markers, STAR labels, edge-of-word markdown, a link's address, escapes and entities, and an added full stop; marks inside a word ("user_id") must survive. Quotes, tables, comments, code blocks (fenced or indented), HTML blocks, definitions, images, footnotes and struck text are not bank text, so a draft that copies them fails. The eval reads the bank with its own line rules, not the drafter's reader |
| `no_markdown` | 1 | No emphasis, code, link, image, footnote, task-box, strikethrough, HTML tag or comment, entity, quote mark or table pipe is left in a draft. Other markup (definition lists, for example) is not checked |
| `coherence` | 1 | At 90, 40, 30 and 20 words, a draft is consecutive sentences of one story, and mid-story opens only on a sentence about what the user did ("I", "We", "My", "Our") or one that opens on a year, with no pronoun, "also", "then", "again", "instead" or "too". The eval's rule is written separately but is the same rule, so the gate checks that the drafter keeps it; whether the rule itself reads well is judged by people (reviewers) |
| `draft_has_match` | 1 | At 90 and 40 words, the draft's own text contains a matched word (fallbacks and title-only picks are left out) |
| `numbers_traceable` | 1 | Every figure in a draft is in the bank |
| `within_limit` | 1 | Drafts fit the 90-word limit |
| `tight_limit` | 1 | At 40 and 20 words, a draft fits whenever a run with a match could, and is otherwise no longer than the shortest such run |
| `fills_limit` | 1 | At four limits, a draft that fits could not take the story's next sentence without going over |
| `result_included` | 1 | A story that fits whole keeps its last sentence, usually its result |
| `result_when_fits` | 1 | At four limits: when a fitting run holds the question's own words, the draft does; and among such runs, when one ends on the result, the draft ends on it. So a tight-limit draft can leave out the result to keep the question's own words |

`coherence`, `verbatim`, `no_markdown`, `tight_limit`, `fills_limit` and `result_when_fits` use their own rules, written separately from the drafter.

## Mutation testing

[`mutants.ts`](mutants.ts) breaks one rule at a time, in the drafter and in the command, 369 mutants in all, and after each break runs the answer unit tests and then the eval on the test, fresh and dev splits. A mutant is caught if anything fails or runs past three minutes. It works on a temporary copy of the repository, so the real files are never changed, and CI runs it on every push. What it covers:

- each first-person word and the year rule that let a sentence open a draft mid-story, each pronoun and word that stops one, and the "IT" exception;
- each failure word, the rule that a failure story must mention what the question names, and the route to it;
- each word ending, the verb and plural rules, and each related-word group;
- each STAR-label, abbreviation and sentence-end rule, and each rule of the markdown reader: comments (block, inline, over a blank line, unclosed, inside a code span), fences (including an unclosed one), indented code, headings (a sentence over `---` is not one), rules, quotes, tables (ending at a line without `|`), block-level and stand-alone HTML tags, definitions, lazy continuation lines, lists (when a number may start one) and task boxes, bold-only lines, `<br>`, email autolinks, wikilinks, stories left empty, invisible and control characters, escapes, line breaks, code spans, struck text, images, footnote marks, links (with nested brackets), autolinks, entities, emphasis pairing, and the bounded look-ahead;
- each word that marks a question as a view, a hard moment, present or past tense, a hypothetical or a general question, and each failure-story title word;
- every ranking tie-break and weight, the minimum score, the number of alternatives, and every rule for choosing the run of sentences, including the running totals and the early stop that keep a long story fast;
- the command's limits on question and bank size, its extra-argument warning, its weak-match and failure messages, and how it prints titles and left-out matches.

All 369 are caught. Rules not in that list (for example each single word inside a related-word group, or the stopword list) are not covered, and in each of rounds 16 to 18 an independent reviewer's own extra mutants found rules the list missed; those were added each time.

## Data

Thirty-two fictional story banks (31 in this folder, plus the example bank) in prose, bullets, numbered lists, STAR format with bold or italic labels, and stories of five to seven sentences, with wrapped list lines, abbreviations ("e.g.", "Dr.", "Ltd."), identifiers such as `customer_ref`, emphasis in every markdown form, sentences that point back with "that" or open with "Since then", "Six months later" or "However", wiki-style markup (links, quotes, tables, comments, code blocks, images, footnotes, task boxes), and quotes, code and comments nested inside list items. Each case was labelled by hand before its first run.

- [`dev.json`](dev.json): 172 cases. Tuned against, including independent reviewers' failing questions (all of the round-18, round-19 and round-20 reviewers' questions, with their own labels).
- [`test.json`](test.json): 215 cases on 21 banks, held out from tuning. It shares two banks with dev, and it has been read after every round since round 1, so it is a weaker check than its name suggests.
- [`fresh.json`](fresh.json): 26 cases on 3 banks ([`fresh/`](fresh)), written in round 14 before that round's changes. It has been re-run every round since (totals only), so it too is now a weaker check than unseen questions.

## Results

| Split | story | candidates | abstain | every other gate |
| --- | --- | --- | --- | --- |
| dev, 172 cases | 0.944 | 0.989 | 0.911 (72 of 79) | 1 |
| test, 215 cases | 0.914 | 0.957 | 0.944 (68 of 72) | 1 |
| fresh, 26 cases | 1 | 1 | 1 | 1 |

Questions written by independent reviewers, on banks of their own, ranged from 59% to 100% right first time in the twenty rounds with figures kept (one an estimate; 88%, 14 of 16, in the latest, on a Notion-style theatre bank), with 75% to 100% of their trick questions refused (10 of 12 in the latest). Expect real questions to land in that range, and check the "Matched on" line and the alternatives.

## What it still gets wrong

- **One ordinary word can link a trick question to a real story.** "Describe a situation where you had to persuade a sceptical colleague" drafts a story through "colleagues"; "Tell us about a time you influenced a senior stakeholder" drafts one through "team" in a title. Such picks are usually flagged as weak.
- **Words the story does not use.** "Tell us about a complex project you delivered on time" gets no draft from a warehouse-move story that never says "project"; "Have you supported a fundraise?" picks the support-queue story. Acronyms under three letters ("CI", "QA") never match.
- **Near forms.** "teachers" does not meet "teach", and "response" does not meet "reply".
- **Short drafts that end on the result.** When the only run that reaches the result and fits is short (because the sentences before it point back), the draft can be just that run: "Missed first appointments fell..." with no setup. That is the rule working as designed; use `--story` with a different question, or rewrite the story so its middle sentences name things instead of saying "it" or "they".
- **Two related words can outrank one exact word.** A story that meets the question only through two words from related-word lists can be suggested ahead of one that holds the question's own word once; the second is then listed as an alternative.
- **Ties go to figures, not to how often a word appears.** "Tell us about a time you made sure shifts were covered" picks a warehouse story that mentions one shift over a rota story that mentions shifts twice, because the warehouse story has more figures; the rota story is listed.
- **Over-cautious openers.** Mid-story, only a sentence about what you did ("I...", "We...", "My...", "Our...") or one opening on a year may start a draft, so "Bookings from screen-reader users went from none to 60 a month." never does, even though it reads fine alone. A draft then starts earlier than you would, or is short. Starting your sentences with "I" or "We" avoids this.
- **Summaries and property lines are copied like any sentence** (only the plain labels listed in the README are dropped). A "_Summary: ..._" or "Role: ... · 2022" line under a heading is your own text, so it is often the first sentence of a draft, and at a tight limit it can be the whole draft.
- **Privacy first can cost text.** A comment that never closes runs to the next story, so a slip can leave out real text after it (a note names the story); a `<!--` inside a code block indented under a list item counts as a comment. A `<details>` toggle is left out whole.
- **Markdown it does not know is copied as text.** Definition lists, `#tags` and other extensions are not read as markup. A line straight after a quote, with no blank line between, is part of the quote unless it starts a list, heading, code fence or rule (as in CommonMark), so it is left out. A story left with nothing to draft from is named in a note.
- **Not measured:** in a story longer than the word limit, the draft can stop before the result.

If your stories use the words your applications ask about, are short, and name things instead of saying "that", matching works well. How each of these came to be found and fixed, round by round, is in [HISTORY.md](HISTORY.md).
