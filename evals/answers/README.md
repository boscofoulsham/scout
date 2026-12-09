# Eval: `scout answer`

Checks the story-bank answers from [`src/draft/answer.ts`](../../src/draft/answer.ts). Deterministic, no API key, under a second. From round 6 every draft is made with the example pipeline's 90-word limit, so trimming to fit is measured too.

```
node evals/answers/run.ts              # held-out test split, every case and gate
node evals/answers/run.ts --split dev  # the dev split, the only one looked at while tuning
```

## What it measures

| Gate | Minimum | Meaning |
| --- | --- | --- |
| `story_accuracy` | 0.85 | Answerable questions whose story is the one a careful person would answer from |
| `abstain_accuracy` | 0.9 | Questions no story fits that correctly get no draft: logistics ("When can you start?") and views or plans ("What is your leadership style?", "How would you approach your first 30 days?") |
| `coherence` | 1 | Drafts, at 90, 40, 30 and 20 words, that are consecutive sentences of one story starting with one that does not point back ("it", "those", "shorten that", "why that kept happening"). From round 10 this uses a rule written separately from the drafter, and from round 11 that rule is deliberately stricter: any "this" or "that" counts. Before round 10 it used the drafter's own rule and could not catch the drafter's mistakes |
| `numbers_traceable` | 1 | Drafts whose every figure appears in the story bank |
| `lead_keeps_question` | 1 | With a distracting lead attached, the question's own words still pick the story |
| `candidates_include` | 0.95 | Answerable questions where the right story is the suggestion or one of the alternatives scout lists |
| `draft_has_match` | 1 | Drafts whose own text contains a word the question matched, at the 90-word limit and at a tight 40-word limit, so a word limit never leaves an answer that does not answer. General-question fallbacks and stories picked on their title alone are left out (see below) |
| `within_limit` | 1 | Drafts that fit the 90-word limit |
| `tight_limit` | 1 | At 40 and 20 words, drafts that fit whenever some run of sentences containing a match could, and are otherwise no longer than the shortest such run. Its sentence-start and word matching are its own (from round 11); it reads the story's sentences and the "Matched on" words from the drafter |
| `fills_limit` | 1 | At 90, 40, 30 and 20 words, drafts that fit the limit and could not take the story's next sentence without going over it, so a draft is as many sentences as fit |
| `result_included` | 1 | Drafts that include the story's last sentence (usually its result) whenever the whole story fits the 90-word limit. The minimum was 0.9 when added in round 9 and was raised to 1 in round 12, before that round's first run, because 0.9 let a regression through |
| `verbatim` | 1 | Drafts whose every sentence is in the bank word for word, allowing only list markers, STAR labels in emphasis ("**Situation:**"), markdown marks at the edge of a word ("**bold**", "`code`") and a full stop added where an item ends. Marks inside a word ("user_id") must survive. The check is written separately from the drafter, and it fails if the drafter's old "strip every underscore" behaviour is put back |

The gates in [`thresholds.json`](thresholds.json) were written before the first run and have not changed. `verbatim` was added in round 4, `candidates_include` in round 5 and `draft_has_match` in round 7, `within_limit` in round 8, and `tight_limit` and `result_included` in round 9, and `fills_limit` in round 13, each before that round's first run. One definition changed after a first run: `draft_has_match` first counted stories picked on their title alone, and its first dev run found two ("launching" for "Partner channel launch", "cleaned" for "Ledger clean-up"). Those stories have no sentence with the question's words, so there is nothing to include; they are now left out of the metric, and scout flags them as weak instead. The minimum did not change. CI runs each one as a markscheme case ([`../markscheme.yml`](../markscheme.yml)).

## Data

Nineteen fictional story banks. Dev: the jobs example ([`examples/jobs/story-bank.md`](../../examples/jobs/story-bank.md)), sales ([`bank-sales.md`](bank-sales.md)), charity ([`bank-charity.md`](bank-charity.md)), nursing ([`bank-nursing.md`](bank-nursing.md)), product ([`bank-product.md`](bank-product.md)), data ([`bank-data.md`](bank-data.md)) and a small STAR one ([`bank-star-dev.md`](bank-star-dev.md)). Test only: operations ([`bank-ops.md`](bank-ops.md)), teaching ([`bank-teaching.md`](bank-teaching.md)), research ([`bank-research.md`](bank-research.md)), hospitality ([`bank-hospitality.md`](bank-hospitality.md)), engineering ([`bank-engineering.md`](bank-engineering.md)), finance ([`bank-finance.md`](bank-finance.md)), STAR format ([`bank-star.md`](bank-star.md)), four-part STAR ([`bank-star4.md`](bank-star4.md)), a three-story bank ([`bank-small.md`](bank-small.md)) STAR stories that point back with "that" ([`bank-star5.md`](bank-star5.md)) prose that points back with "that" after many verbs ([`bank-prose-that.md`](bank-prose-that.md)) and stories of five to seven sentences, one titled as a failure ([`bank-long.md`](bank-long.md)). The test split also uses the jobs and sales banks. Between them they use prose, bullets, numbered lists, wrapped list lines, abbreviations ("e.g.", "Dr.", "i.e.", "Ltd." mid-sentence), short plurals, long sentences that the word limit trims, identifiers such as `customer_ref`, and STAR labels in bold or italics. Every case was labelled by hand before its first run.

- [`dev.json`](dev.json): 84 cases. The matching rules were tuned against these. Cases from 35 on came from independent reviewers' reports (and their banks), so they count as seen.
- [`test.json`](test.json): 164 cases, held out. Each batch was written before the round of changes it tests was first run: 35 before any tuning, 24 in round 3 (teaching bank, view and plan questions), 24 in round 4 (research and hospitality banks, views asked in new ways), 17 in round 5 (engineering bank, "biggest weakness" and other trick questions), 14 in round 6 (finance bank, a story about a failure, disagreement and conflict questions), 12 in round 7 (behavioural questions no story fits, worded unlike the reviewers' ones), 9 in round 8 (STAR bank), 10 in round 9 (four-part STAR and three-story banks), 7 in round 10 (stories that point back with "that", questions about the user's own failures and mistakes), 5 in round 11 ("that" after many verbs, a "managed" and "manager" trap), 7 in round 12 (longer stories, a story titled as a failure). One held-out label was changed in round 12, before that round's changes were run: "Tell us about a time you failed" on the finance bank now expects the "Failed system rollout" story, which round 10 had labelled no draft (the case carries a note). The gates apply to this split. The eval prints how many cases are answerable, have no fitting story and carry a lead; from round 11 a lead case with no fitting story is counted once.

## Results

| Round | Split | story | abstain | coherence | numbers | lead |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | dev, first run | 0.783 | 0.625 | 1 | 1 | 1 |
| 2 | dev, after tuning | 0.957 | 1 | 1 | 1 | 1 |
| 2 | test, first 35 cases | 0.875 | 1 | 1 | 1 | 1 |
| 3 | dev, 40 cases | 0.958 | 0.923 | 1 | 1 | 1 |
| 3 | test, 59 cases | 0.944 | 1 | 1 | 1 | 1 |
| 4 | dev, 53 cases | 0.969 | 0.944 | 1 | 1 | 1 |
| 4 | test, 83 cases | 0.941 | 1 | 1 | 1 | 1 |
| 5 | dev, 64 cases | 0.972 | 0.96 | 1 | 1 | 1 |
| 5 | test, 100 cases | 0.917 | 1 | 1 | 1 | 1 |
| 6 | dev, 70 cases | 0.975 | 0.963 | 1 | 1 | 1 |
| 6 | test, 114 cases | 0.928 | 0.976 | 1 | 1 | 1 |
| 7 | dev, 76 cases | 0.976 | 0.906 | 1 | 1 | 1 |
| 7 | test, 126 cases | 0.932 | 0.94 | 1 | 1 | 1 |
| 8 | dev, 79 cases | 0.977 | 0.909 | 1 | 1 | 1 |
| 8 | test, 135 cases | 0.938 | 0.942 | 1 | 1 | 1 |
| 9 | dev, 79 cases | 0.977 | 0.909 | 1 | 1 | 1 |
| 9 | test, 145 cases | 0.933 | 0.925 | 1 | 1 | 1 |
| 10 | dev, 82 cases | 0.976 | 0.919 | 1 | 1 | 1 |
| 10 | test, 152 cases | 0.935 | 0.947 | 1 | 1 | 1 |
| 11 | dev, 82 cases | 0.976 | 0.919 | 1 | 1 | 1 |
| 11 | test, 157 cases | 0.928 | 0.947 | 1 | 1 | 1 |
| 12 | dev, 84 cases | 0.976 | 0.923 | 1 | 1 | 1 |
| 12 | test, 164 cases | 0.913 | 0.948 | 1 | 1 | 1 |
| 13 | dev, 84 cases | 0.976 | 0.923 | 1 | 1 | 1 |
| 13 | test, 164 cases | 0.913 | 0.948 | 1 | 1 | 1 |

`candidates_include` (the right story suggested or listed) was 0.95 on test in round 5, exactly at its gate, 0.957 in round 6, 0.959 in round 7 and 0.963 in round 8 (1 on dev each time). `verbatim` scored 1 on every test run since round 4, `draft_has_match` 1 on test in rounds 7 and 8, and `within_limit` 1 on test in rounds 8 and 9 (on dev, its first run caught one over-limit draft before the round-8 fix). In round 9, `candidates_include` was 0.978, `tight_limit` 1 (its first dev run caught one draft longer than needed, which the round-9 fix removed) and `result_included` 1.

Two measurement changes in round 10 were made after its first test run and are disclosed here: the coherence check was extended from 90 and 40 words to 30 and 20 as well, because a 30-word draft opened on "Finance wanted me to find out why that kept happening." and neither the drafter's nor the eval's rule caught it. Both rules were then fixed. The gates did not change.

One round-9 result needs saying plainly: the first test run after the round's changes failed `draft_has_match` (0.989). "Tell us about a time you influenced a senior stakeholder" drafted a story picked through a related word in its title ("team" for "stakeholder"), and "Matched on" listed nothing. That was a labelling bug, found on the held-out split: title matches of every kind are now listed and marked "(title)", and the pick is flagged. The gates were not changed; the numbers above are from the run after the fix, and the question itself is still a miss (a draft where none should be). On dev, before the round-4 parser fix, it caught two drafts that cut a wrapped list item in half (0.925).

What changed between rounds:

- **Round 2:** tighter word matching, two more groups of related words (events, people development), and a single loose coincidence ("book" and "booked") no longer enough to answer.
- **Round 3**, after a review found the abstain set too easy:
  - Word endings must be real endings, so "worked" no longer meets "workflow".
  - A hit on a word most stories share counts half.
  - Questions about a view or a plan need a strong match.
  - "cut" and "lower" joined the improvement words.
  - Answers come from one story only. A second story's opening sentence was often a setup with no result.
- **Round 4**, after a review found text being changed and views slipping through:
  - A wrapped list line joins its item, and a list item can hold several sentences, so nothing is cut or gets an extra full stop mid-sentence.
  - Sentences do not end at "e.g.", "Dr.", an initial, or before a lower-case word.
  - A short word's plural counts as the same word ("donor", "donors").
  - Views, habits and plans are recognised by how the question is framed ("How do you...", "Why do you...", "What would you...", with no "Have you", "a time" or "an example"), not only by a list of phrases.
  - On equal scores, the story with more of the question's own words wins over one with only related words.
  - "Matched on" lists only words in the title or the drafted sentences.
- **Round 5**, after a review found "What is your biggest weakness?" drafting your best achievement:
  - A view question is checked before the general-question fallback, so "biggest weakness", "biggest failure" and "what does success mean to you" get no draft.
  - "would" and "could" always mark a plan or a hypothetical.
  - A view question needs two of its own words in a story, not just a high score.
  - A word most stories share counts one point less, never below a related word; a word in a story's title counts more.
  - "across" left the teamwork words; "Ltd.", "Inc." and "etc." can end a sentence.
  - The output lists up to two other stories that matched, and `--story` drafts from the one the user picks.
- **Round 6**, after a review found text changed and matches misreported:
  - Markdown marks are removed only in pairs around words, so "user_id" is copied as written.
  - The word limit is applied before the sentences are chosen, so the run that fits is the one picked and "Matched on" describes exactly what is drafted.
  - No sentence is cut at "Ltd.", "Inc." or "etc.", so "At Example Ltd. I replaced..." stays whole.
  - "mistake", "failure", "conflict", "disagree", "culture" and "values" mark a trick question only when no story uses the word, or when "your" comes first ("your biggest failure").
  - An empty `--story` is refused, and the command and the drafter find stories the same way.
- **Round 7**, after a review found tight word limits dropping the matching sentence and single ordinary words drafting:
  - A drafted run always includes a sentence that matches; trimming to the word limit never removes the last one.
  - A mid-sentence "that" ("a harness that compared...") no longer counts as leaning on the sentence before.
  - "Matched on" lists matches in the drafted sentences, then title-only matches marked "(title)"; a pick on the title alone is flagged.
  - More ordinary words are ignored ("went", "without", "above", "people"), "should" marks a pitch, "failed" meets "failure", and "missed" joined the words for hard moments.
  - A rule that needed two matching words for longer questions was tried and dropped: dev story accuracy fell to 0.71.
- **Round 8**, after a review found STAR-format banks breaking the word limit:
  - A sentence that starts with markdown ("**Action:** I...", "`ERP` records...") now splits from the one before.
  - STAR labels in emphasis are dropped like list markers, and a label line starts a new block.
  - Among runs that contain a match, one within the word limit always beats one over it.
- **Round 9**, after a review found long drafts at tight limits and STAR results left out:
  - When no run with a match fits the limit, the shortest one is drafted, not the highest-scoring.
  - A draft can be up to four sentences, so a four-part STAR story keeps its result when it fits.
  - The "most stories share it" discount changes only the ranking; the bar a story must clear uses full points, so small banks keep their matches.
  - Every title match is listed in "Matched on", marked "(title)".
  - The verbatim check no longer accepts a sentence that is only the start of a longer word ("by 1." in "by 1.5m").
- **Round 10**, after a review found a draft opening on "My manager asked me to shorten that." and a coherence gate that graded the drafter with its own rule:
  - The coherence check is now written separately from the drafter. Removing the round-10 fix from the drafter makes it fail on the held-out split (0.99); with the fix it scores 1.
  - "that" points back when it ends a clause, follows a preposition, or follows a question word or verb ("why that kept happening").
  - Words join a related-word group only as themselves or with a plain inflection, so "short" and "quickly" no longer reach the improvement words through "shorter" and "quicker".
  - A question about something you did wrong ("a time you failed", "a time you made a mistake") always gets no draft, with a message that says it asks about a hard moment.
  - "Matched on" lists each question word once.
  - One dev case was relabelled: "Give an example of a time you failed" no longer expects the pump-failure prediction story, because it asks about the user's own failure.
- **Round 11**, after a review found "I took that to our operations lead" opening a draft (no list of verbs before "that" is complete):
  - Any "that" now stops a sentence opening a run mid-story, like "it" and "this". A sentence with "that" is still drafted, only never first. Putting the round-10 rule back makes the eval fail on the held-out split (coherence 0.98).
  - "er" and "ers" are no longer word endings, so "manager" does not meet "managed" as another form of the same word. (It still met it through the leadership words until round 13.) The cost: "trained other teachers" no longer meets "teach" (the right story is listed as an alternative).
  - The eval's coherence rule is stricter than the drafter's, and the tight-limit check uses its own word matching.
  - Logistics questions ("When can you start?") get a message that says they read as a practical question; the help lists exit code 2.
- **Round 12**, after a review found five-sentence stories losing their result and a path that drafted more than the documented four sentences:
  - A draft is now as many consecutive sentences as fit the word limit (any number), always with a match, with a pull toward ending on the story's last sentence. Every coherent run is a candidate; when none fits, the shortest wins. Putting back a four-sentence cap, or removing the pull toward the result, makes `result_included` fail on the held-out split (0.981 and 0.896).
  - "a time you failed" is answered from a story whose title says it is a failure ("Failed product launch"), and refused otherwise with a message that says so.
  - The improvement word group ("cut", "fell", "faster") is gone: those words end almost every story, so "improved X" met them all. The cost: "How have you cut response times?" no longer meets "fell" and gets no draft.
  - "work", "worked" and "working" are ignored as framing verbs.
- **Round 13**, after a review found drafts stopping short of the limit on equal scores:
  - Among runs that fit, equal scores go to the longer run, so a draft is as many sentences as fit. A new `fills_limit` gate checks it at four limits; putting the old tie-break back makes it fail on the held-out split (0.873).
  - "manager" and "owned" left the leadership words, so "managed" no longer meets "manager" there either.

## What it still gets wrong

`abstain_accuracy` counts every case with no fitting story, including one asked with a lead (55 of 58 on test in rounds 12 and 13); the eval's header counts that lead case under "with a lead", which is why it shows 57.

The test misses from rounds 12 and 13 (the same) show the limit of word matching:

- "Tell us about a complex project you delivered on time" gets no draft. The warehouse story never says "project", "deliver" or "on time".
- "Have you supported a fundraise?" picks the support-queue story because of "support" (it lists the fundraising story as an alternative). The fundraising story says "round" and "investor", not "fundraise".
- "How have you supported the development of junior researchers?" picks lab automation over student supervision, again through "support" and "researchers".
- "How have you developed junior engineers?" picks the on-call story (it lists the graduate programme as an alternative).
- "Tell us about improving CI" gets no draft: words under three letters are ignored, so acronyms such as "CI" or "QA" never match. This was found on the test split, so it is reported here and left unfixed rather than tuned away.
- "How have you cut response times?" gets no draft (see round 12), and "Describe a time you saved a team time" suggests the failed-launch story and lists the reporting story.
- "How have you trained other teachers?" suggests the reading story ("trained") and lists the curriculum story, which says "teach": since round 11, "teachers" and "teach" do not meet.
- In the three-story bank, "How have you grown revenue?" suggests the pricing story and lists the sales-territory story, and "Tell us about a time you influenced a senior stakeholder" drafts the hiring story through "team" in its title (flagged as a title-only match).
- "What do you think makes a good finance team?" drafts the month-end story. It is a view question, but that story contains both "finance" and "team", which meets the two-word rule.
- "Describe a situation where you had to persuade a sceptical colleague" drafts the curriculum story, a behavioural question no story fits, matched through one word ("colleagues"). This is the most common way scout goes wrong: an ordinary word links a trick question to a real story.

On dev, "using data to drive a decision" picks the reporting story over the pricing model (both are data work), and "improved data quality" drafts from the reporting story when no story is really about data quality.

Independent reviewers' own questions scored lower than the eval: about 70 to 75% right before round 3, about 60% (16 of 27) before round 4, 69% (25 of 36) before round 5, 81% right first time (21 of 26; 92% suggested or listed, 17 of 18 trick questions refused) before round 6, 89% right first time (25 of 28; 93% suggested or listed) but only 21 of 27 trick questions refused before round 7, 76% right first time (19 of 25; 84% suggested or listed, 12 of 15 trick questions refused) before round 8, 93% (28 of 30; 11 of 14 trick questions refused) before round 9, 77% right first time (20 of 26; 85% suggested or listed, 12 of 14 trick questions refused) before round 10, 88% (22 of 25; every right story suggested or listed, 13 of 14 trick questions refused) before round 11, 89% of all outcomes right (33 of 37 answerable right first time, 17 of 19 trick questions refused) before round 12, and 86% right first time (25 of 29; 90% suggested or listed, 16 of 18 with no fitting story refused) before round 13, on banks written in other styles. Their failures are now dev cases. Expect real questions to do somewhat worse than the test split, and use the "Matched on" line to check each pick. Not measured: in a story longer than the word limit, the draft can stop before the result (`result_included` only counts stories that fit whole). A sentence that opens with a noun pointing back ("The client renewed...") can still start a draft. If your stories use the words your applications ask about, are short, and name things instead of saying "that", matching works well.
