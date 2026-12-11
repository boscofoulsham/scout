# scout answer eval: history

How `scout answer` and its eval changed over seventeen rounds of independent review, with every number and every change made after a held-out run. The current state is in [README.md](README.md).

## Results by round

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
| 14 | dev, 84 cases | 0.976 | 0.923 | 1 | 1 | 1 |
| 14 | test, 164 cases | 0.913 | 0.948 | 1 | 1 | 1 |
| 14 | fresh, 26 cases | 1 | 1 | 1 | 1 | 1 |
| 15 | dev, 86 cases | 0.976 | 0.927 | 1 | 1 | 1 |
| 15 | test, 170 cases | 0.916 | 0.95 | 1 | 1 | 1 |
| 15 | fresh, 26 cases | 1 | 1 | 1 | 1 | 1 |
| 16 | dev, 86 cases | 0.976 | 0.927 | 1 | 1 | 1 |
| 16 | test, 175 cases | 0.919 | 0.951 | 1 | 1 | 1 |
| 16 | fresh, 26 cases | 1 | 1 | 1 | 1 | 1 |
| 17 | dev, 86 cases | 0.976 | 0.927 | 1 | 1 | 1 |
| 17 | test, 175 cases | 0.919 | 0.951 | 1 | 1 | 1 |
| 17 | fresh, 26 cases | 1 | 1 | 1 | 1 | 1 |
| 18 | dev, 86 cases | 0.976 | 0.927 | 1 | 1 | 1 |
| 18 | test, 180 cases, first run | 0.922 | 0.935 | 1 | 1 | 1 |
| 18 | test, 180 cases | 0.922 | 0.952 | 1 | 1 | 1 |
| 18 | fresh, 26 cases | 1 | 1 | 1 | 1 | 1 |
| 19 | dev, 116 cases | 0.966 | 0.927 | 1 | 1 | 1 |
| 19 | test, 188 cases | 0.926 | 0.953 | 1 | 1 | 1 |
| 19 | fresh, 26 cases | 1 | 1 | 1 | 1 | 1 |
| 20 | dev, 143 cases | 0.932 | 0.925 | 1 | 1 | 1 |
| 20 | test, 188 cases | 0.926 | 0.953 | 1 | 1 | 1 |
| 20 | fresh, 26 cases | 1 | 1 | 1 | 1 | 1 |
| 21 | dev, 172 cases | 0.944 | 0.911 | 1 | 1 | 1 |
| 21 | test, 188 cases | 0.926 | 0.953 | 1 | 1 | 1 |
| 21 | fresh, 26 cases | 1 | 1 | 1 | 1 | 1 |
| 22 | dev, 172 cases | 0.944 | 0.911 | 1 | 1 | 1 |
| 22 | test, 197 cases, before the reader changes | 0.914 | 0.924 | 0.955 | 0.962 | 1 |
| 22 | test, 197 cases | 0.922 | 0.939 | 1 | 1 | 1 |
| 22 | fresh, 26 cases | 1 | 1 | 1 | 1 | 1 |
| 23 | dev, 172 cases | 0.944 | 0.911 | 1 | 1 | 1 |
| 23 | test, 207 cases, before the changes | 0.875 | 0.941 | 1 | 1 | 1 |
| 23 | test, 207 cases | 0.912 | 0.941 | 1 | 1 | 1 |
| 23 | fresh, 26 cases | 1 | 1 | 1 | 1 | 1 |
| 24 | dev, 172 cases | 0.944 | 0.911 | 1 | 1 | 1 |
| 24 | test, 215 cases | 0.914 | 0.944 | 1 | 1 | 1 |
| 24 | fresh, 26 cases | 1 | 1 | 1 | 1 | 1 |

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
  - The eval's coherence rule became stricter than the drafter's for "this" and "that", and the tight-limit check got its own word matching. (It did not yet cover every opener the drafter knows; that came in round 15.)
  - Logistics questions ("When can you start?") get a message that says they read as a practical question; the help lists exit code 2.
- **Round 12**, after a review found five-sentence stories losing their result and a path that drafted more than the documented four sentences:
  - A draft is now as many consecutive sentences as fit the word limit (any number), always with a match, with a pull toward ending on the story's last sentence. Every coherent run is a candidate; when none fits, the shortest wins. Putting back a four-sentence cap, or removing the pull toward the result, makes `result_included` fail on the held-out split (0.981 and 0.896).
  - "a time you failed" is answered from a story whose title says it is a failure ("Failed product launch"), and refused otherwise with a message that says so.
  - The improvement word group ("cut", "fell", "faster") is gone: those words end almost every story, so "improved X" met them all. The cost: "How have you cut response times?" no longer meets "fell" and gets no draft.
  - "work", "worked" and "working" are ignored as framing verbs.
- **Round 13**, after a review found drafts stopping short of the limit on equal scores:
  - Among runs that fit, equal scores go to the longer run, so a draft is as many sentences as fit. A new `fills_limit` gate checks it at four limits; putting the old tie-break back makes it fail on the held-out split (0.873).
  - "manager" and "owned" left the leadership words, so "managed" no longer meets "manager" there either.

- **Round 14**, after a review found the pull toward the result unguarded, some mutations uncaught and a held-out split read for 13 rounds:
  - A new held-out split, `fresh.json`, was written before any round-14 change and run once; its per-case lines are hidden unless asked for, as are the test split's.
  - Among runs that fit, one that ends on the story's result now always beats one that does not (it used to be a score bonus that a matching sentence could outweigh). The new `result_when_fits` gate checks it at four limits; removing the rule fails it on all three splits (0.884, 0.776, 0.563).
  - A new `no_markdown` gate catches markdown left in a draft. Underscore pairs inside identifiers ("`bin_id` and `sku_code`") and "Then..."/"So..." openers in the fresh banks now catch the two mutations that slipped through in round 13.
  - "saved" meets "saving" (verb endings on a three-letter stem).
  - One measurement change after a first run, disclosed: the first round-14 test run failed `result_when_fits` (0.98) on two cases where the eval's own matching was looser than the drafter's ("auditors" for "audit", and "around"). That check now uses exact words.
  - Leftover multi-story structure was removed from the code (one pick, one story title).
- **Round 15**, after a review found a draft opening on "Since then...", "showed" linking questions to "trade show" and "stand-up", and nine drafter rules that could be deleted without any test noticing:
  - More openers point back: "since then", "from then on", "by then", "in the end", "by the end", "eventually", "yet", "the outcome(s)", "the effect(s)". The eval's rule now covers every opener and pronoun the drafter's does, plus "this" and "that" anywhere.
  - "IT" in capitals is the department, not the pronoun, in both rules.
  - The event words are whole words ("trade", not "trade show"), "stand" is gone, and "show", "showed" and "demonstrated" are framing verbs.
  - "led" joined the leadership words.
  - Unit tests were added for the openers the reviewer named, each emphasis form and the "IT" exception; deleting any one of ten such rules failed at least one test. (This round's note first said every pronoun was covered; round 16's mutation run showed "its", "this" and "these" were not.)
  - The eval's header counts every case once, using the same "no fitting story" count as `abstain_accuracy`.
  - 6 held-out test cases (a bank with *em*, _em_, __bold__, "Since then", "In the end" and an IT acronym) were written before the round's changes.
- **Round 16**, after a review found that most ranking and matching rules could be deleted without any test noticing, and that the round-15 note overclaimed:
  - [`mutants.ts`](mutants.ts) now breaks each of 124 rules in turn and requires a unit test or eval gate to fail. Its first run caught 82 of 121; after new unit tests (one per surviving rule) all 124 are caught, and CI runs it on every push.
  - Writing those tests found a real bug: a related word with a dropped "e" ("negotiating" for "negotiate") never joined its group. Groups now allow it.
  - Ranking and run-choice rules are small named functions (`rankPoints`, `compareCandidates`, `sentenceWeight`, `betterRun`) with direct tests.
  - Time phrases that count from earlier ("Six months later", "Within weeks", "In the first term", "By the summer") no longer open a draft mid-story.
  - The weak-match warning comes from what the story matched, and the output says when matched words sat in sentences left out to fit the limit.
  - 5 held-out test cases on a bank of time-phrase openers were written before the round's changes.
- **Round 17**, after a review found a misleading "left out to fit the word limit" message, `--story` drafts with no matching sentence, and 15 rules its own extra mutants could delete:
  - Among runs that fit, one holding the question's own words now beats one that matches only through a related word, before the pull toward the result. `result_when_fits` was rewritten to the full order (own words first, then the result) after its first run under the new rule, using the drafter's notion of a word form; this is a definition change after a run, disclosed here.
  - `--story` keeps the rule that a draft holds a matching sentence whenever the story has one.
  - The message about matches left out no longer blames only the word limit.
  - `mutants.ts` grew from 124 to 228 mutants: abbreviations, bullets, sentence ends, every view, hard-moment, tense, hypothetical, general-question and failure-title word, and the command's own guards. Each has a unit test. Two alternatives that could never matter on their own ("means to you" inside "to you", "what have you" inside "have you") were removed rather than tested.
  - The README notes that the test split has been read every round; the browser guide says to check the page's address before entering personal details.
  - The mutation run found a performance bug. With the bank-size limit removed it hung, and timing showed why: choosing the run of sentences rescored every sentence of every candidate run, so a 200-sentence story took 26 seconds, well within the size limit. Sentences are now scored once and runs built with running totals, stopping once a run with a match is over the limit; 200 sentences take under 50 ms and a bank at the 200 KB limit about half a second. (Corrected in round 19: that held for many short stories, but one 167 KB story whose only match was its last sentence still took 19 seconds.) A speed test and a mutant guard it, and the mutation run now works on a temporary copy with a three-minute limit per command, after two runs were cut off mid-way by environment restarts (one left a mutated line in the command file, which was found and restored).

- **Round 18**, after a review found that a failure-titled story never answered "a time you made a mistake", that connectives ("However,", "After three months,", "Instead,") could open a draft mid-story, and that the docs overclaimed:
  - A question about your own failure, mistake or setback is answered from a story whose title says it is one, the best-matching if several, as long as the story mentions anything else the question names ("a mistake with a customer" needs customers in it). The output says why that story was used. Disagreements and difficult people still get no draft.
  - Connectives and time phrases that answer something earlier ("However", "Instead", "In response", "Following", "After three months", "Weeks later") no longer open a draft mid-story; the eval's coherence rule covers them too. "Following" and "After" block some sentences that do stand alone ("Following orders is not my style.").
  - `--story` says when the chosen story shares no word with the question.
  - The docs no longer say the fresh split was run once (it has been re-run every round since round 14), the "That spring" example was wrong (any "that" blocks a sentence), and two related words outranking one exact word is now listed as a known limit.
  - `mutants.ts` grew from 230 to 281 mutants: the new failure rules and words, each connective and time phrase, and eight rules the round-17 review broke without any test noticing (### subheadings, control characters in the draft, `--story` never weak, the shared-word discount needing three stories, sentence splits before a currency sign, list numbers past 9, and the figures tie-break and its input).
  - 5 held-out test cases on a new bank (`bank-connect.md`) were written before the round's changes; one label ("Describe a time you disagreed with your manager." expects no draft) was corrected before any run. After the first run, one older test case ("a mistake with a customer") drafted from a failure story that never mentions customers; the rule was narrowed (the story must mention what the question names) rather than the label changed.

- **Round 19**, after a review found markdown and HTML comments copied into drafts, a "failed launch you led" question answered from a story whose text merely says a site "failed", a 19-second case, and nine rules its own mutants could break unnoticed:
  - Text that is not the user's own prose never reaches a draft: HTML comments (a private note in a comment used to be copied), quotes, tables, code blocks, footnote and link definitions, rules, images, footnote marks, struck-through text, HTML tags and task boxes. A link keeps its text. The eval's `verbatim` and `no_markdown` checks were widened to match, and `no_markdown` now names what it checks.
  - A failure word ("failed", "mistake") makes a story fair game from its text only if that story also shares another of the question's words, so "predict pump failures" still works and "a failed product launch you led" no longer drafts the accessibility story.
  - Writing a test for that found a second path: "a time you failed an audit" was drafted from a story whose audit failed, because the question passed as a view with two of its words in the story. A question about your own hard moment ("you failed", "you disagreed") is now never answered by word matching, only from a failure-titled story or with `--story`.
  - A failure question that names something no failure-titled story mentions now says so ("your story titled as a failure ... does not mention it") instead of suggesting you title a story as a failure.
  - Any sentence opening "The ..." no longer opens a draft mid-story ("The line was not live for nine days" with no line mentioned before). The eval's coherence rule does the same.
  - Choosing the run of sentences now uses running totals, jumps straight to the first matching sentence, and copies sentences only for a new best: the 19-second story takes about half a second, with a test for it.
  - Four related-word groups (fundraising, accessibility, retention, onboarding) came from the reviewer's misses; all 30 of their questions and their bank are now dev cases.
  - `answer.ts` was split: reading the bank (`story-bank.ts`), word matching (`words.ts`) and question kinds (`question.ts`). The failure check runs once per question.
  - `mutants.ts` grew from 281 to 307: the markup rules, the new run loop, a direct test per related-word group (removing one group used to move a split's score without crossing its gate), and the reviewer's nine survivors. Two of those could never change a result and were removed instead: a length guard in the verb rule, and a third weak-match message that a draft holding a matching sentence never reaches.
  - 8 held-out test cases on a new wiki-style bank (`bank-markup.md`) were labelled before their first run, but written after this round's changes.

- **Round 20**, after a review found drafts opening on "Doing so...", "Two weeks in, ..." and "None of the records...", markup still reaching drafts (indented code, a footnote over two lines, a table without a leading pipe, an HTML block, entities, a link whose address has brackets), a byte-order mark hiding the first story, "reduced missed appointments" refused as a failure, and a 28-second input:
  - Two claims in earlier entries were wrong. Round 18's "connectives and time phrases no longer open a draft mid-story" held only for the ones listed; round 19's "text that is not the user's own prose never reaches a draft" held only for the forms it handled.
  - The line-by-line regexes were replaced by a small markdown reader ([`markdown.ts`](../../src/draft/markdown.ts)): blocks in one pass over the lines (fenced and indented code, quotes and their lazy continuation lines, tables with or without a leading pipe, HTML blocks, definitions, rules, ATX and setext headings, lists), and inline text in one pass over the characters (links and images with nested brackets, code spans, struck text, tags, autolinks, entities, escapes, and emphasis paired the CommonMark way). Look-ahead for a closing mark is bounded, so 180 KB of any one pathological pattern reads in under a second. Installing a markdown package was not allowed in this environment, so the reader is our own; the eval's verbatim check reads the bank with separate line rules.
  - The rule for where a draft may open mid-story was turned round. A list of openers that point back can never be complete, so now only a sentence about what the user did ("I", "We", "My", "Our") or one that opens on a year may, still never with a pronoun or "also", "then", "again", "instead" or "too". Mean draft length across all 220 eval drafts did not change (37.7 words at 90, 32.1 at 40).
  - "missed" on its own no longer marks a hard moment or a failure ("reduced missed appointments"); "you missed" still does. "Culture" and "values" get their own message instead of being called a hard moment.
  - A byte-order mark, zero-width and bidi characters, terminal escapes and control characters are removed before reading. Closing "#"s on a heading are dropped, a `# heading` ends the story above it, and `--story` prefers an exact title (now tested).
  - The command's refusal messages moved into one function.
  - All 27 of the round-19 reviewer's questions and their bank are now dev cases.
  - One measurement change after a first run, disclosed: `tight_limit` compared the question's words to the story on their first five letters, so "start" met "starter", which the drafter never matches, and it failed one new dev case. Question words are now compared whole; the draft's matched story words keep the five-letter comparison.
  - `mutants.ts` now holds 293 mutants: the ones for the old regex parser and the opener lists were replaced by ones for the reader, the parser and the new opener rule. It now checks first that the unmutated code passes, and stops if it does not: one run this round began on a failing test, so every mutant looked caught. That run was thrown away. Its rerun found 28 survivors. Tests were added for 17 of them, including speed tests that the slow versions fail by a wide margin. The other 11 could never change a result, so their code was removed instead: eight contractions in the opener rule ("I'm" already matches through "I"), emphasis marks before a sentence split (they are gone by then), the "missed" skip, and stripping control characters from the draft a second time. A second full run then caught 291 of 295; the 4 survivors were fixed the same way (two tests for "again" and "instead"; two titles no longer cleaned twice), and those parts were re-run on their own.

- **Round 21**, after a review found the new reader still dropping or changing text where a slip in a notes file is likely, a failure story drafted for "a missed deadline on a grant" that never mentions a grant, and one quadratic pattern:
  - A correction to round 20: "180 KB of any one pathological pattern reads in under a second" was wrong for repeated code fences, whose look-ahead rescanned the rest of the file each time (1.6 s at 180 KB). That look-ahead is now computed once from the end of the file, and eight more line patterns are speed-tested.
  - Text the reader no longer loses: a wrapped line starting "2024." (an ordered item may break into a paragraph only when numbered 1, as in CommonMark); a paragraph starting with an inline tag ("<b>Result:</b> ..."; only CommonMark's block-level tags, or a tag alone on its line, start an HTML block); prose straight after a table; a result line straight above `---`; and every story after an unclosed `<!--` (comments are now read inline, so a `<!--` in a code span is just text, and one that never closes drops only the rest of its paragraph, or runs to the next story heading if a blank line comes first).
  - `<br>` separates sentences, `<help@example.com>` shows the address, and `[[wikilinks]]` show their text.
  - A story left with nothing to draft from is named in a note on the command's error output.
  - A failure question now needs a failure-titled story that mentions every other word it names, not just one: "a missed deadline on a grant application" is refused, with a message naming the words the story does not mention. Measured before the change on all three splits: no right answer was lost, and dev's refusal rate rose from 0.899 to 0.911. A second change was tried and dropped: refusing stories that match only one of three or more question words cut dev's right-story rate from 0.944 to 0.656.
  - A disagreement question in a bank that has a failure story now says that scout never drafts disagreements, instead of "no story in your bank is about one".
  - The look-ahead cache is now local to each read, not a module-level variable.
  - All 29 of the round-20 reviewer's questions and their Obsidian-style bank are now dev cases, with their labels.
  - `mutants.ts` holds 314 mutants. Two survivors of the first run were tested (a fence closed only by a shorter fence, a block-level tag straight under a sentence). Three were code that could never change a result and was removed: a comment-block branch (inline handling covers it), an extra step for a rule under a sentence, and forcing a failure story's run to hold a match (the run order already prefers one).

- **Round 22**, after a review found that the reader treated markdown as flat: a quote or code block inside a list item leaked into drafts (the `>` mark and a SQL statement included), a list, heading, fence or rule straight after a quote was dropped with it, a comment spanning list items leaked, and a bold result line inside a paragraph was dropped:
  - A correction to round 21: its README said the reader "departs from CommonMark only so that a slip never hides your text". The quote and bold-line rules above did hide text, so that sentence now lists the four departures without the promise.
  - 9 held-out test cases on a new bank (`bank-nested.md`) were written and labelled before any change. On the old reader they failed `verbatim` (0.955) and `no_markdown` (0.962); both now pass. Two of the nine still miss: "cut fees" picks the checkout story on a tie, and "managed a vendor relationship" drafts the supplier story through a related word. Both are documented limits and the labels stand.
  - A list item is now read as a document of its own: the rest of its line, lines indented to its text (with blank lines between them), and unindented lines that carry on its text. So a quote, code block or nested list inside an item is handled like one anywhere else. Items nest up to eight deep; deeper lines are read as text, which keeps 90,000 markers on one line from exhausting the stack (it now takes 56 ms) and a 2,000-step staircase quick (8 s before the cap, 0.16 s after).
  - A quote or definition stops at a line that starts a list, heading, fence or rule, as in CommonMark.
  - Comments are removed in one pass before anything else is read, so a private note is dropped whatever it spans; a `<!--` inside a code span or fence stays code. The inline and paragraph-level comment handling this replaced was removed.
  - A line that is only bold text is a sub-heading only at the start of a paragraph and without a full stop.
  - No full stop is added after a colon ("I wrote a clean-up script:").
  - The eval's own reader learned the same quote and bold rules, written separately.
  - `mutants.ts` holds 322 mutants. The first run of the new ones left five survivors; four now have tests that tell the versions apart, and one was a branch that CommonMark's simpler rule makes unnecessary, so it was removed.

- **Round 23**, after a review found private comments copied into drafts after a lone ```` ``` ```` or `~~~` used as a divider, `[Result]: ...` lines silently dropped as link definitions, a bold result paragraph dropped, a 7-second paragraph of 97,000 short lines, plain `Context:` / `Result:` labels copied into every draft, and everyday failure questions ("how you fixed it", "what happened") refused:
  - Corrections: round 22's README still said all four departures from CommonMark were "meant to keep a slip from hiding your text", though the bold-line rule hid text; and the CHANGELOG, `--help` and the `result_when_fits` gate description said a draft ends on the result "whenever a run with a match that ends there fits", though since round 17 the question's own words come first. Both now say what the code does.
  - 10 held-out test cases on a new bank (`bank-labels.md`: plain labels, setext titles, hard wrapping) were written and labelled before any change. Before: 1 of 8 answerable questions right; after: 6 of 8, and both trick questions refused throughout. The two still missed ("started something new for your community", "made sure a team had enough people") need meaning, not words, and the labels stand.
  - The comment pass and the reader now share one rule for where code ends (a fence at any indent; one that never closes ends at the next story heading). Inside a fence, a comment that closes there is removed too, since code is never drafted.
  - `[Label]: text` is prose unless it holds a link address; `[^1]: ...` is still a footnote.
  - A line that is only bold text now stands as its own sentence instead of being dropped as a sub-heading.
  - Line breaks are read in one pass before the inline scan (the 97,000-line paragraph now reads in milliseconds); the command reads the bank once, not three times; the figures check now looks only at the stories as read.
  - Plain labels at the start of a line (`Context:`, `What I did:`, `Result:` and others on a fixed list) are dropped like STAR labels, and the first letter after any removed label is made a capital; the eval's verbatim check allows exactly that change.
  - A failure story no longer has to mention words about the aftermath ("fixed", "put it right", "what happened", "did next", "changed afterwards"); "-ship" joins the word endings ("membership", "members").
  - `mutants.ts` holds 346 mutants. The first run of the new ones left nine survivors: five now have tests (an unclosed comment after an unclosed fence, a fence a shorter one does not close, an unclosed comment in an indented fence, a comment ended by a fence, the "Situation" label). Four could never change a result: reading the bank once (speed only), the figures check reading the stories rather than the file (drafts are copied from the stories, so it cannot fail either way; it stays as a backstop), "put" and "did" among the failure framing words (both are already ignored as common words, so they were removed), and the fence-length check in the comment pass (comment state resets at every fence line).
  - `# of ...` wrapped inside a paragraph is text, not a top-level heading; a full stop is no longer added after a closing bracket or quote that follows one.

- **Round 24**, after a review found private comment text in drafts in two layouts (a story commented out whole, whose comment was cut short at the first heading inside it; and a comment after a fence line indented inside a paragraph, which the comment pass and the reader read differently), raw `<pre>` / `<script>` blocks drafted after a blank line, and failure drafts that held no matching sentence or never stated the failure:
  - Corrections: round 22's "a private note is dropped whatever it spans", the README's "private notes stay private" and the help's "HTML comments ... are never copied" were all false in those layouts. The README and help now describe the rules, and say that they can leave out more than CommonMark would.
  - 8 held-out test cases on a new bank (`bank-private.md`) were written and labelled before any change; four can be answered only from the private text. Before: two of those four drafted private text (the commented-out story and the `<details>` toggle), and the sponsor story drafted a comment's opening mark; after: all 8 right. The eval's own reader now leaves out the same regions, written separately, so `verbatim` fails a draft that copies them.
  - Comments: removed in one pass that finds code fences by the reader's own rule. A comment closes at the first closing mark only if no new opening mark comes first (comments do not nest); a closed comment runs past headings, and one that never closes runs to the next story heading. `%% ... %%` (Obsidian) counts too. Notes name any story a comment hides and any story where a comment never closes. A stray run of three or more backticks in prose is dropped.
  - `<pre>`, `<script>`, `<style>`, `<textarea>` (as in CommonMark) and `<details>` (a departure, for privacy) run to their closing tag, or to the next story heading if they never close.
  - Failure stories: a draft now holds a matching sentence, and prefers runs that start at the story's first sentence, so the failure itself is told. Words about where ("career", "job", "role", "professional") join the aftermath words a failure story need not mention.
  - "the same" joins the words that stop a sentence opening a draft mid-story; the help says "everything else the question names", matching the code.
  - `mutants.ts` holds 369 mutants; every new one was caught on its first run.

## Independent reviewers' own questions

Independent reviewers' own questions, on banks written in other styles, scored lower than the eval. Their failures became dev cases.

| Before round | Right first time | Suggested or listed | Trick questions refused |
| --- | --- | --- | --- |
| 3 | about 70 to 75% | not kept | not kept |
| 4 | 59% (16 of 27) | not kept | not kept |
| 5 | 69% (25 of 36) | not kept | not kept |
| 6 | 81% (21 of 26) | 92% | 17 of 18 |
| 7 | 89% (25 of 28) | 93% | 21 of 27 |
| 8 | 76% (19 of 25) | 84% | 12 of 15 |
| 9 | 93% (28 of 30) | not kept | 11 of 14 |
| 10 | 77% (20 of 26) | 85% | 12 of 14 |
| 11 | 88% (22 of 25) | 100% | 13 of 14 |
| 12 | 89% (33 of 37) | not kept | 17 of 19 |
| 13 | 86% (25 of 29) | 90% | 16 of 18 |
| 14 | 81% (22 of 27) | 93% (25 of 27) | 14 of 16 |
| 15 | 73% (19 of 26) | 77% (20 of 26) | 14 of 14 |
| 16 | 77% (20 of 26) | 85% (22 of 26) | 14 of 16 |
| 17 | 90% (27 of 30) | 93% (28 of 30) | 14 of 15 |
| 18 | not kept (the round-17 review's own counts were lost in an environment restart) | not kept | not kept |
| 19 | 69% (11 of 16) | 88% (14 of 16) | 12 of 14 |
| 20 | 73% (11 of 15) | 87% (13 of 15) | 11 of 12 |
| 21 | 100% (17 of 17) | 100% (17 of 17) | 9 of 12 |
| 22 | 88% (14 of 16) | 88% (14 of 16) | 9 of 12 |
| 23 | 88% (14 of 16) | 88% (14 of 16) | 11 of 12 |
| 24 | 88% (14 of 16) | 88% (14 of 16) | 10 of 12 |

Before round 12 the count was of all outcomes, not only answerable questions right first time.
