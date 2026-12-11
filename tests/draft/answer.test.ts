import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { asksForView, commentNotes, emptyStories, failureStories, betterRun, failureFit, inlineText, compareCandidates, draftAnswer, findStory, rankPoints, sentenceWeight, viewKind, numbersIn, numbersTraceable, parseStoryBank, selectStories, splitProse, standsAlone, stripEmphasis, wordsMatch } from "../../src/draft/answer.ts";

const BANK = `# Intro that belongs to no story

## Reporting pack

I built the weekly reporting pack for 40 staff. It cut the Monday job from 6 hours to 45 minutes. Leaders used it every week.

## Pricing model

I found 14 accounts priced 15% below their segment. Repricing added £210k of annual revenue.

## Supplier review

- Renegotiated 3 carrier contracts
- Saved £86k over twelve months.
`;
const OPTS = { maxWords: 120, bannedWords: [] };

describe("parseStoryBank", () => {
  it("reads one story per ## heading, splits sentences and bullets, and ignores the intro", () => {
    const stories = parseStoryBank(BANK);
    expect(stories.map((s) => s.title)).toEqual(["Reporting pack", "Pricing model", "Supplier review"]);
    expect(stories[0]?.sentences).toHaveLength(3);
    expect(stories[2]?.sentences).toEqual(["Renegotiated 3 carrier contracts.", "Saved £86k over twelve months."]);
  });

  it("drops headings with no body and returns nothing for an empty file", () => {
    expect(parseStoryBank("## Empty\n\n## Also empty\n")).toEqual([]);
    expect(parseStoryBank("")).toEqual([]);
  });
});

describe("selectStories", () => {
  const stories = parseStoryBank(BANK);

  it("picks the story whose words overlap the question most", () => {
    expect(selectStories(stories, "Tell us about a time you improved revenue with pricing")?.pick.story.title).toBe("Pricing model");
  });

  it("answers from one story only", () => {
    expect(selectStories(stories, "Describe a result. Reporting pack carrier contracts renegotiated")?.pick.story.title).toBe("Reporting pack");
  });

  it("lets a lead break ties but never replace the question", () => {
    const question = "How have you saved money?";
    const lead = "Pricing analyst. Reporting pack, weekly reporting, pricing and revenue for 40 staff.";
    expect(selectStories(stories, question, lead)?.pick.story.title).toBe("Supplier review");
    expect(selectStories(stories, "Why astronomy?", lead)).toBeNull();
  });

  it("answers a general question from the first story and says so", () => {
    const s = selectStories(stories, "What is your biggest achievement?");
    expect(s?.fallback).toBe("first-story");
    expect(s?.pick.story.title).toBe("Reporting pack");
    expect(selectStories(stories, "What is your notice period?")).toBeNull();
  });

  it("does not answer from a single coincidental short word", () => {
    const bank = parseStoryBank("## Events\n\nI booked 3,000 badge scans at 5 trade shows.\n");
    expect(selectStories(bank, "What is your favourite book?")).toBeNull();
    expect(selectStories(bank, "Have you run a conference or event?")?.pick.story.title).toBe("Events");
  });

  it("returns null when nothing overlaps", () => {
    expect(selectStories(stories, "Why do you like astronomy?")).toBeNull();
  });
});

describe("wordsMatch", () => {
  it("matches endings but not a short word inside a longer one", () => {
    expect(wordsMatch("process", "processes")).toBe(true);
    expect(wordsMatch("improve", "improvement")).toBe(true);
    expect(wordsMatch("save", "saved")).toBe(true);
    expect(wordsMatch("team", "teams")).toBe(true);
    expect(wordsMatch("work", "workflow")).toBe(false);
    expect(wordsMatch("book", "bookings")).toBe(false);
    expect(wordsMatch("data", "date")).toBe(false);
    expect(wordsMatch("worked", "workflow")).toBe(false);
    expect(wordsMatch("career", "careful")).toBe(false);
    expect(wordsMatch("general", "generate")).toBe(false);
    expect(wordsMatch("parted", "partner")).toBe(false);
    expect(wordsMatch("recruitment", "recruiting")).toBe(true);
    expect(wordsMatch("improve", "improving")).toBe(true);
  });
});

describe("questions that do not fit a story bank", () => {
  const stories = parseStoryBank(readFileSync(new URL("../../examples/jobs/story-bank.md", import.meta.url), "utf8"));

  it.each([
    "How would you approach your first 90 days in this role?",
    "Describe a situation where you had to deal with a difficult stakeholder.",
    "Tell us about your leadership style.",
    "Tell us about a time you worked under pressure to a tight deadline.",
    "How do you handle conflict in a team?",
  ])("gets no draft: %s", (q) => {
    expect(selectStories(stories, q)).toBeNull();
  });

  it("still answers a view question that a story matches strongly", () => {
    expect(selectStories(stories, "What is your style when you renegotiate carrier contracts?")?.pick.story.title).toBe("Supplier cost review");
  });

  it("treats 'most impactful' as a general question", () => {
    expect(selectStories(stories, "What's the most impactful thing you've done?")?.fallback).toBe("first-story");
  });
});

describe("words most stories share", () => {
  const ward = parseStoryBank(`## Sepsis screening

Sepsis screening on the ward was missed for 1 in 5 patients. I introduced a screening tool on the ward. Missed screens fell to 1 in 50.

## Agency spend

Cut agency spend by £1.5m across the ward and two others. I built a bank of 40 nurses to cover shifts.

## Falls

Falls on the ward were the highest in the hospital. I set up hourly rounding on the ward. Falls dropped by 30%.
`);

  it("count for less, so the story about the question wins over the one set in the same place", () => {
    expect(selectStories(ward, "How have you reduced costs on your ward?")?.pick.story.title).toBe("Agency spend");
  });
});

describe("asksForView", () => {
  it.each([
    "Why do you want this job?",
    "How do you cope with a patient's family who is angry?",
    "What is your approach to stakeholder management?",
    "What would your first week here look like?",
    "How would your colleagues describe you?",
    "Are you available to work weekends?",
    "Tell us about your leadership style.",
    "Tell us about a mistake you made.",
  ])("treats as a view, habit or plan: %s", (q) => {
    expect(asksForView(q)).toBe(true);
  });

  it.each([
    "Tell us about a time you reduced costs.",
    "Have you trained chefs?",
    "How did you cut ramp time?",
    "Give an example of building reporting for leadership.",
    "How have you grown a donor base?",
  ])("treats as asking for something done: %s", (q) => {
    expect(asksForView(q)).toBe(false);
  });

  it("drafts nothing for 'Why do you want this job?' on the example bank, though a story says 'job'", () => {
    const bank = readFileSync(new URL("../../examples/jobs/story-bank.md", import.meta.url), "utf8");
    expect(draftAnswer(bank, "Why do you want this job?", OPTS)).toBeNull();
  });
});

describe("view questions are never answered as general ones", () => {
  const bank = readFileSync(new URL("../../examples/jobs/story-bank.md", import.meta.url), "utf8");

  it.each([
    "What is your biggest weakness?",
    "What has been your biggest failure?",
    "Tell us about your biggest mistake.",
    "What does success mean to you?",
    "What would success look like in your first 90 days?",
    "What is your proudest achievement outside work?",
  ])("drafts nothing: %s", (q) => {
    expect(draftAnswer(bank, q, OPTS)).toBeNull();
  });

  it("still answers a general achievement question, flagged for checking", () => {
    const a = draftAnswer(bank, "What is your biggest achievement?", OPTS);
    expect(a?.fallback).toBe("first-story");
    expect(a?.weak).toBe(true);
  });
});

describe("alternatives and --story", () => {
  const stories = parseStoryBank(readFileSync(new URL("../../examples/jobs/story-bank.md", import.meta.url), "utf8"));

  it("lists other stories that also matched, with what matched in each", () => {
    const s = selectStories(stories, "Give an example of using data to drive a decision.");
    expect(s?.alternatives.length).toBeGreaterThan(0);
    expect(s?.alternatives.map((a) => a.title)).toContain("Pricing model");
    expect(s?.alternatives.every((a) => a.matched.length > 0)).toBe(true);
    expect(s?.alternatives.map((a) => a.title)).not.toContain(s?.pick.story.title);
  });

  it("drafts from the story the user names, by title or its start, and picks its sentences by the question", () => {
    const s = selectStories(stories, "How did you find accounts priced too low?", "", { story: "pricing" });
    expect(s?.chosen).toBe(true);
    expect(s?.weak).toBe(false);
    expect(s?.pick.story.title).toBe("Pricing model");
    expect(s?.pick.sentences.join(" ")).toContain("14 accounts");
    expect(selectStories(stories, "anything", "", { story: "no such story" })).toBeNull();
  });
});

describe("round-5 review fixes", () => {
  it("keeps marks inside words and strips only paired emphasis", () => {
    expect(stripEmphasis("keyed on `customer_ref` and **checked nightly**, see user_id")).toBe("keyed on customer_ref and checked nightly, see user_id");
    expect(stripEmphasis("2 * 3 * 4 = 24")).toBe("2 * 3 * 4 = 24");
    const [story] = parseStoryBank("## Ledger\n\nI keyed the ledger on `customer_ref` and the user_id.\n");
    expect(story?.sentences[0]).toBe("I keyed the ledger on customer_ref and the user_id.");
  });

  it("chooses sentences that fit the word limit and reports matches only from them", () => {
    const long = "word ".repeat(40).trim();
    const bank = `## Portal\n\nOur support team had no shared record and ${long}. They tried a shared inbox and ${long}. I built a portal on Airtable and email fell by 45%.\n`;
    const a = draftAnswer(bank, "Tell us about a portal you built on Airtable.", { maxWords: 90, bannedWords: [] });
    expect(a?.text).toContain("Airtable");
    for (const m of a?.matched ?? []) expect(a?.text.toLowerCase()).toContain((m.split(" (")[0] ?? "").slice(0, 5));
  });

  it("treats a hard part of work as a story's topic when a story uses the word, and as a trick question otherwise", () => {
    const stories = parseStoryBank("## Pumps\n\nI used sensor data to predict pump failures. Stops fell by 30%.\n\n## Team\n\nI changed the culture of a 12-person team. Missed deadlines fell.\n");
    expect(asksForView("Describe a time you used data to predict failures.", stories)).toBe(false);
    expect(asksForView("Tell us about changing a team's culture.", stories)).toBe(false);
    expect(asksForView("Tell us about a time you disagreed with your manager.", stories)).toBe(true);
    expect(asksForView("What is your biggest failure?", stories)).toBe(true);
  });

  it("finds a story by exact title, then by the start of one, ignoring case and accents, and never by an empty name", () => {
    const stories = parseStoryBank("## Café launch\n\nI opened it.\n\n## Café launch party\n\nWe held it.\n");
    expect(findStory(stories, "cafe launch")?.title).toBe("Café launch");
    expect(findStory(stories, "CAFÉ LAUNCH P")?.title).toBe("Café launch party");
    expect(findStory(stories, "  ")).toBeUndefined();
  });
});

describe("round-6 review fixes", () => {
  const bank = `## Diff harness

I wrote a diff harness that compared every nightly export with the previous one, flagging any row whose totals moved by more than a set tolerance. It ran on 40 tables. Query costs fell by £1.5m a year.
`;

  it("keeps the matching sentence under a tight word limit, even if it alone is over the limit", () => {
    for (const maxWords of [90, 40, 20]) {
      const a = draftAnswer(bank, "Tell us about a diff harness you wrote.", { maxWords, bannedWords: [] });
      expect(a?.text).toContain("diff harness");
      expect(a?.matched.some((m) => m.startsWith("harness"))).toBe(true);
    }
    const tight = draftAnswer(bank, "Tell us about a diff harness you wrote.", { maxWords: 20, bannedWords: [] });
    expect(tight?.checks.find((c) => c.id === "word-limit")?.passed).toBe(false);
  });

  it("treats any 'that' as possibly leaning on the sentence before, since no list of verbs is complete", () => {
    expect(standsAlone("I wrote a harness that compared exports.")).toBe(false);
    expect(standsAlone("That cut errors by half.")).toBe(false);
    expect(standsAlone("I wrote a harness to compare exports.")).toBe(true);
  });

  it("flags a story picked on its title alone as weak", () => {
    const s = selectStories(parseStoryBank("## Market launch\n\nSigned 4 resellers in the Nordics.\n"), "Tell us about launching in a new market.");
    expect(s?.matched).toEqual(["launching (launch) (title)", "market (title)"]);
    expect(s?.weak).toBe(true);
  });

  it("meets 'failure' from 'failed', and treats 'should' as a pitch, not an achievement", () => {
    expect(wordsMatch("failed", "failure")).toBe(true);
    expect(asksForView("Why should we hire you?")).toBe(true);
  });

  it("ignores generic words such as 'went' and 'without'", () => {
    const stories = parseStoryBank("## Launch\n\nWe went live without a delay and grew 3 times.\n");
    expect(selectStories(stories, "How have you influenced people without authority?")).toBeNull();
    expect(selectStories(stories, "Tell us about a time you went above and beyond.")).toBeNull();
  });
});

describe("speed", () => {
  // About 0.2 s today; without the early stop when a run is over the limit it takes about 9 s.
  it("drafts from a 5,000-sentence story in under two seconds", () => {
    const bank = `## Big\n\n${"I cut costs. ".repeat(5_000)}\n`;
    const started = Date.now();
    const a = draftAnswer(bank, "How have you cut costs?", { maxWords: 90, bannedWords: [] });
    expect(a).not.toBeNull();
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});

describe("question kinds, word by word (killing mutants)", () => {
  it.each([
    ["style", "Tell us about your style."],
    ["philosophy", "Tell us about your philosophy."],
    ["approach to", "Tell us about an approach to hiring."],
    ["your approach", "Tell us about your approach."],
    ["weakness", "Tell us about a weakness."],
    ["prioritise", "Tell us about prioritising work."],
    ["motivate", "Tell us about what motivates you."],
    ["to you", "Tell us about what matters to you."],
    ["describe you", "Tell us about how friends describe you."],
    ["see yourself", "Tell us about where you see yourself."],
    ["outside work", "Tell us about life outside work."],
  ])("treats a question about %s as a view", (_word, question) => {
    expect(asksForView(question)).toBe(true);
  });

  it.each([
    ["mistake", "Tell us about a mistake."],
    ["failure", "Tell us about a failure."],
    ["failed", "Tell us about a project that failed."],
    ["fail", "Tell us about when projects fail."],
    ["setback", "Tell us about a setback."],
    ["regret", "Tell us about a regret."],
    ["conflict", "Tell us about a conflict."],
    ["disagree", "Tell us about when colleagues disagree."],
    ["culture", "Tell us about culture."],
    ["values", "Tell us about values."],
  ])("treats a question about a hard part (%s) as a view when no story uses the word", (_word, question) => {
    expect(asksForView(question, [])).toBe(true);
  });

  it.each([
    "Tell us about a time you failed.",
    "Tell us about a time you fail at something.",
    "Tell us about a time you got it wrong.",
    "Tell us about a time you messed up.",
    "Tell us about a time you missed a deadline.",
    "Tell us about a time you fell short.",
    "Tell us about a time you disagreed with your boss.",
  ])("treats something the user did wrong as a hard moment even when a story uses the words: %s", (question) => {
    const stories = parseStoryBank("## Ops\n\nWe failed over servers, fail fast, got the order wrong once, messed up nothing, missed no deadline, fell short of nothing and disagreed rarely.\n");
    expect(asksForView(question, stories)).toBe(true);
  });

  it.each([
    "How do you plan projects?", "How will you plan projects?", "Are you able to travel?", "What is your notice period?",
    "What are your hours?", "Say what you think of remote work.", "Say how you feel about travel.", "Can you travel?",
  ])("treats a present-tense question as a view: %s", (question) => {
    expect(asksForView(question)).toBe(true);
  });

  it.each(["What would change?", "What could change?", "Why should we pick you?"])("treats a hypothetical as a view: %s", (question) => {
    expect(asksForView(question)).toBe(true);
  });

  it.each([
    "Can you tell us, have you led a team?",
    "Is your team bigger, and has your work grown it?",
    "Had you led a team before, and can you share it?",
    "How do you know, and what did you do?",
    "Can you share a time you cut costs?",
    "Can you give an example of when you reduced costs?",
    "Can you tell us about cutting costs?",
    "Can you walk us through a project?",
  ])("treats a present-tense question that asks for something done as not a view: %s", (question) => {
    expect(asksForView(question)).toBe(false);
  });

  it.each(["Failed launch", "Failure of a launch", "Mistakes I made", "Setbacks", "What went wrong", "Lessons learned", "What I learned"])(
    "counts a story titled %s as the user's own hard moment",
    (title) => {
      expect(failureFit("Tell us about a time you made a mistake.", parseStoryBank(`## ${title}\n\nI ran it.\n`))?.titled).toHaveLength(1);
    },
  );

  it.each([
    "Tell us about an achievement.", "Tell us about your achievements.", "Tell us about an accomplishment.",
    "Tell us about work you are proud of.", "Tell us about your proudest moment.", "Tell us about your biggest win.",
    "Tell us about your impact.", "Tell us about a success.", "Tell us about your best work.",
    "Tell us about your strongest moment.", "Tell us about the most significant moment.", "Tell us about a highlight.",
  ])("answers a general question from the first story: %s", (question) => {
    const stories = parseStoryBank("## Alpha\n\nI planted trees.\n\n## Beta\n\nI painted walls.\n");
    expect(selectStories(stories, question)?.fallback).toBe("first-story");
  });

  it.each([
    "e.g.", "i.e.", "vs.", "cf.", "al.", "approx.", "dept.", "incl.", "no.", "nos.", "fig.", "Mr.", "Mrs.", "Ms.", "Dr.",
    "Prof.", "Rev.", "St.", "Sr.", "Jr.", "Mt.", "etc.", "Ltd.", "Inc.", "Co.", "Corp.", "plc.", "llc.", "est.", "U.S.", "U.K.", "E.U.",
  ])("never ends a sentence at %s", (abbr) => {
    expect(splitProse(`See ${abbr} Example here. Next one.`)).toEqual([`See ${abbr} Example here.`, "Next one."]);
  });

  it("reads + and * bullets, and ends sentences at ? and !", () => {
    expect(parseStoryBank("## A\n\n+ One thing\n* Two thing\n")[0]?.sentences).toEqual(["One thing.", "Two thing."]);
    expect(splitProse("Did it work? Yes it did. Wow! Great.")).toEqual(["Did it work?", "Yes it did.", "Wow!", "Great."]);
  });

  it("keeps a run with the question's own words over one that only matches a related word and ends on the result", () => {
    const bank = "## Training\n\nTaught SQL to six analysts in weekly sessions.\nSix weekly sessions, one hour each. Ad hoc data requests to my team fell by half.\n";
    const a = draftAnswer(bank, "Have you ever taught or mentored colleagues?", { maxWords: 20, bannedWords: [] });
    expect(a?.text).toContain("Taught SQL");
  });

  it("keeps a matching sentence when the story is chosen with --story, even a related-word match", () => {
    const bank = "## Carriers\n\nI ran the depot for two years. I renegotiated 3 carrier contracts. I now run the depot alone.\n";
    const a = draftAnswer(bank, "Tell us about negotiating.", { maxWords: 10, bannedWords: [], story: "Carriers" });
    expect(a?.text).toBe("I renegotiated 3 carrier contracts.");
  });
});

describe("every rule has a test (killing mutants from evals/answers/mutants.ts)", () => {
  it.each(["Its margin rose by 3 points.", "This cut costs by 10%.", "These sales grew by half."])("does not open a run on: %s", (sentence) => {
    expect(standsAlone(sentence)).toBe(false);
  });

  it.each([
    "Six months later, the waiting list was down to 7 weeks.",
    "Within weeks the alerts stopped.",
    "In the first term we recruited 22 volunteers.",
    "By the summer we had raised £9,400.",
  ])("does not open a run on a time phrase that counts from earlier: %s", (sentence) => {
    expect(standsAlone(sentence)).toBe(false);
  });

  it("reads a STAR label with the colon outside the emphasis, and a label line starts a new sentence", () => {
    const [a] = parseStoryBank("## A\n\n**Action**: I split returns into lanes.\n");
    expect(a?.sentences).toEqual(["I split returns into lanes."]);
    const [b] = parseStoryBank("## B\n\n**Situation:** Returns took 21 days\n**Action:** I split returns into lanes.\n");
    expect(b?.sentences).toEqual(["Returns took 21 days.", "I split returns into lanes."]);
  });

  it.each([
    ["We used tools, e.g. Excel and SQL. It worked.", ["We used tools, e.g. Excel and SQL.", "It worked."]],
    ["We used one, i.e. March data. It worked.", ["We used one, i.e. March data.", "It worked."]],
    ["We sold books, pens etc. The shop grew.", ["We sold books, pens etc. The shop grew."]],
    ["We opened in the U.K. Then we grew.", ["We opened in the U.K. Then we grew."]],
  ])("never ends a sentence at an abbreviation: %s", (text, sentences) => {
    expect(splitProse(text)).toEqual(sentences);
  });

  it.each([
    ["improve", "improvements"],
    ["quick", "quickly"],
    ["connect", "connection"],
    ["connect", "connections"],
    ["organise", "organisation"],
    ["organise", "organisations"],
    ["improve", "improving"],
    ["fail", "failures"],
    ["saved", "saving"],
  ])("matches %s and %s through a real ending", (a, b) => {
    expect(wordsMatch(a, b)).toBe(true);
  });

  it("treats a short word's plural as the same word, with no help from the title", () => {
    const bank = "## Giving\n\nIt brought in 3,000 new donors.\n\n## Shop\n\nI ran a shop.\n";
    expect(selectStories(parseStoryBank(bank), "How have you grown a donor base?")?.pick.story.title).toBe("Giving");
  });

  it("does not read 'deal with' as a sales deal", () => {
    const bank = "## Big deal\n\nI closed a £2m deal with a bank.\n";
    expect(selectStories(parseStoryBank(bank), "Tell us about a time you had to deal with a late shipment.")).toBeNull();
  });

  it.each([
    ["Tell us about working with stakeholders.", "## Weekly sessions\n\nI ran weekly sessions with every department.\n"],
    ["Tell us about supporting clients.", "## Tickets\n\nI answered 300 user tickets a week.\n"],
    ["Tell us about negotiating.", "## Carriers\n\nI renegotiated 3 carrier contracts.\n"],
    ["Have you led a project?", "## Rollout\n\nI took on leadership of the rollout.\n"],
    ["Tell us about events.", "## Expos\n\nI staffed a booth at 5 expos.\n"],
    ["Tell us about something you created.", "## Intake\n\nI designed a new intake form.\n"],
  ])("finds a story only through a related word: %s", (question, bank) => {
    const s = selectStories(parseStoryBank(bank), question);
    expect(s?.matched.some((m) => m.includes("(related:"))).toBe(true);
  });

  it("does not answer from a loose short-word link alone (2 points, under the bar of 3)", () => {
    expect(selectStories(parseStoryBank("## Trip\n\nI booked 3,000 hotel rooms.\n"), "Tell us about a book you wrote.")).toBeNull();
  });

  it("discounts a shared word by one point, never below 2, for ranking only", () => {
    expect(rankPoints(4, true)).toBe(3);
    expect(rankPoints(3, true)).toBe(2);
    expect(rankPoints(2, true)).toBe(2);
    expect(rankPoints(4, false)).toBe(4);
  });

  it("breaks ties between stories in the documented order", () => {
    const base = { score: 5, exact: 1, ctx: 0, breadth: 1, figures: 0, index: 1 };
    const later = { ...base, index: 2 };
    expect(compareCandidates({ ...later, score: 6 }, base)).toBeLessThan(0);
    expect(compareCandidates({ ...later, exact: 2 }, base)).toBeLessThan(0);
    expect(compareCandidates({ ...later, ctx: 3 }, base)).toBeLessThan(0);
    expect(compareCandidates({ ...later, breadth: 2 }, base)).toBeLessThan(0);
    expect(compareCandidates({ ...later, figures: 1 }, base)).toBeLessThan(0);
    expect(compareCandidates(later, base)).toBeGreaterThan(0);
    // An earlier key outweighs every later one.
    expect(compareCandidates({ ...later, exact: 2, ctx: 9, breadth: 9, figures: 9 }, { ...base, score: 6 })).toBeGreaterThan(0);
  });

  it("weighs a sentence by its question matches first, then the lead, then a figure", () => {
    expect(sentenceWeight(1, 0, false)).toBe(10);
    expect(sentenceWeight(0, 3, false)).toBe(3);
    expect(sentenceWeight(0, 0, true)).toBe(1);
    expect(sentenceWeight(2, 0, false)).toBeGreaterThan(sentenceWeight(0, 9, true));
  });

  it("chooses between runs in the documented order", () => {
    const run = (n: number, score: number, fits: boolean, endsOnResult = false) => ({ run: Array.from({ length: n }, () => "w"), score, fits, endsOnResult });
    expect(betterRun(run(1, 0, true), run(1, 99, false))).toBe(true);
    expect(betterRun(run(1, 0, true, true), run(3, 99, true))).toBe(true);
    expect(betterRun(run(1, 5, true), run(2, 3, true))).toBe(true);
    expect(betterRun(run(2, 5, true), run(1, 5, true))).toBe(true);
    expect(betterRun(run(1, 0, false), run(2, 9, false))).toBe(true);
    expect(betterRun(run(1, 9, false), run(1, 0, false))).toBe(true);
  });

  it("lists exactly two alternatives when more stories match", () => {
    const bank = ["A", "B", "C", "D"].map((t, i) => `## ${t}\n\nI cut costs by ${i + 1}0%.\n`).join("\n");
    expect(selectStories(parseStoryBank(bank), "How have you cut costs?")?.alternatives).toHaveLength(2);
  });

  it("drafts at most four sentences when called without a word limit", () => {
    const bank = "## Long\n\nI cut costs. I hired two staff. I trained both. I wrote a plan. I ran the plan. Costs fell 9%.\n";
    expect(selectStories(parseStoryBank(bank), "How have you cut costs?")?.pick.sentences.length).toBe(4);
  });

  it("says when the story matched more than the drafted sentences hold", () => {
    const bank = "## Bid\n\nI wrote a funding bid for the trust that won £64,000 over three years for the youth service. Our trustees asked me to train two other staff in bid writing.\n";
    const a = draftAnswer(bank, "Describe a successful funding bid you wrote.", { maxWords: 15, bannedWords: [] });
    expect(a?.storyMatched.length).toBeGreaterThan(a?.matched.length ?? 0);
    expect(a?.weak).toBe(false);
  });
});

describe("round-17 review fixes", () => {
  it.each([
    "However, deliveries slipped.", "Instead, we moved back.", "Instead of waiting we moved back.", "In response, we cut prices.",
    "In turn, sales grew.", "Afterward we grew.", "Following the launch, sales grew.", "Nevertheless we grew.",
    "Nonetheless we grew.", "Therefore we grew.", "Thus we grew.", "Consequently we grew.", "Even so we grew.",
    "On top of that we grew.", "At first sales fell.", "At that point we stopped.", "Over time we grew.",
    "Soon after we grew.", "After three months, sales grew.", "After two weeks we grew.", "After a year we grew.",
    "Eighteen months later we grew.", "Twelve weeks later we grew.", "A year later we grew.", "Two terms later we grew.",
    "Within weeks we grew.", "Within a year we grew.", "In the first week we grew.", "In the next quarter we grew.",
    "By the summer we grew.", "By the end of the year we grew.",
  ])("does not let a run open mid-story on: %s", (sentence) => {
    expect(standsAlone(sentence)).toBe(false);
  });

  it("blocks any sentence opening on 'Following', even one that does not point back (a known over-block)", () => {
    expect(standsAlone("Following orders is not my style.")).toBe(false);
  });

  it.each(["We moved the office in March.", "Our survey went to 400 customers.", "I chose a new supplier."])(
    "lets a plain sentence open a run: %s",
    (sentence) => expect(standsAlone(sentence)).toBe(true),
  );

  const bank = parseStoryBank(
    "## Failed supplier switch\n\nI moved our packaging to a cheaper supplier. Deliveries slipped by a week. I moved half the orders back.\n\n" +
      "## Customer survey\n\nI ran a survey of 400 customers. Answers showed delivery times mattered most.\n",
  );

  it.each([
    "Tell us about a time you made a mistake.", "Describe a setback you faced.", "Tell us about a time you failed.",
    "What has been your biggest setback, and how did you handle it?", "Describe a failure and what you learned from it.",
    "Tell us about something that went wrong.", "Tell us about a time you messed up.", "Tell us about a time you fell short.",
    "Tell us about a time you got it wrong.", "Tell us about a mistake with a supplier.", "When did you fail?",
    "What is your biggest regret?", "Tell us about a time you missed.",
  ])("answers a failure question from the story titled as one: %s", (question) => {
    expect(asksForView(question, bank)).toBe(false);
    const picked = selectStories(bank, question);
    expect(picked?.pick.story.title).toBe("Failed supplier switch");
    expect(picked?.fallback).toBe(question.includes("supplier") ? picked?.fallback : "hard-moment");
  });

  it("needs the failure story to mention what the question names", () => {
    expect(failureStories("Tell us about a mistake with a customer.", bank)).toEqual([]);
    expect(failureStories("Tell us about a mistake with a supplier.", bank).map((s) => s.title)).toEqual(["Failed supplier switch"]);
    expect(selectStories(bank, "Tell us about a mistake with a customer.")).toBeNull();
    expect(failureStories("Tell us about a time you led a team.", bank)).toEqual([]);
    expect(selectStories(bank, "Tell us about a deadline you missed.")).toBeNull();
  });

  it("does not unlock conflict or difficult-person questions", () => {
    expect(selectStories(bank, "Describe a time you disagreed with your manager.")).toBeNull();
    expect(selectStories(bank, "Tell us about a conflict at work.")).toBeNull();
  });

  it("picks the failure story that fits best when there are several", () => {
    const two = parseStoryBank(
      "## Failed launch\n\nI launched a feature too early. Use stayed at 3%.\n\n## Failed supplier switch\n\nI moved packaging to a cheaper supplier. Deliveries slipped.\n",
    );
    expect(selectStories(two, "Tell us about a mistake with a supplier.")?.pick.story.title).toBe("Failed supplier switch");
    expect(selectStories(two, "Tell us about a time you made a mistake.")?.pick.story.title).toBe("Failed launch");
  });
});

describe("rules a round-17 review could break unnoticed", () => {
  it("drops ### subheadings inside a story", () => {
    expect(parseStoryBank("## H\n\nI ran the stall.\n\n### Detail\n\nI sold 40 boxes.\n")[0]?.sentences).toEqual(["I ran the stall.", "I sold 40 boxes."]);
  });

  it("drops list numbers past 9", () => {
    expect(parseStoryBank("## L\n\n10. I ran the stall.\n11. I sold 40 boxes.\n")[0]?.sentences).toEqual(["I ran the stall.", "I sold 40 boxes."]);
  });

  it("splits a sentence before one that opens with a currency sign", () => {
    expect(splitProse("I cut costs. £40k was saved. $5k more came later. €2k too.")).toEqual(["I cut costs.", "£40k was saved.", "$5k more came later.", "€2k too."]);
  });

  it("never flags a story chosen with --story as weak", () => {
    const bank = parseStoryBank("## Survey\n\nI ran a survey of 400 customers.\n\n## Stall\n\nI ran a stall.\n");
    expect(selectStories(bank, "Tell us about penguins.", "", { story: "Survey" })?.weak).toBe(false);
  });

  it("only discounts words most stories share when there are at least three stories", () => {
    // Both stories share "booked". With two stories nothing is discounted, so the exact "booked" wins the tie.
    const bank = parseStoryBank("## Hall\n\nI booked a hall.\n\n## Dinners\n\nI book and host dinners.\n");
    expect(selectStories(bank, "How have you booked and hosted guests?")?.pick.story.title).toBe("Hall");
  });

  it("prefers the story with figures when everything else ties", () => {
    const bank = parseStoryBank("## One\n\nI cut supplier costs.\n\n## Two\n\nI cut supplier costs by 12%.\n");
    expect(selectStories(bank, "How have you cut supplier costs?")?.pick.story.title).toBe("Two");
  });
});

describe("rules a round-18 review could break unnoticed", () => {
  it("counts another ending as a full match only on words of six letters or more", () => {
    expect(selectStories(parseStoryBank("## Walls\n\nI paint walls for the council.\n"), "Have you painted murals?")).toBeNull();
    expect(selectStories(parseStoryBank("## Bikes\n\nI repair bikes for the council.\n"), "Have you repaired roofs?")?.pick.story.title).toBe("Bikes");
  });

  it("counts a plural in -es as the same word (dish, dishes)", () => {
    expect(selectStories(parseStoryBank("## Stock\n\nI washed dishes for the cafe.\n"), "Tell us about a dish.")?.pick.story.title).toBe("Stock");
  });

  it("does not match on 'dealt with'", () => {
    const a = draftAnswer("## Desk\n\nI dealt with complaints from customers.\n", "Tell us about a time you dealt with customer complaints.", OPTS);
    expect(a?.matched.join(" ")).not.toContain("dealt");
  });

  it("lets a lead pick a story for a general question only on a real match", () => {
    const bank = parseStoryBank("## Shop\n\nI ran a shop.\n\n## Classrooms\n\nI painted classrooms.\n");
    expect(selectStories(bank, "What is your biggest achievement?", "We paint schools.")?.fallback).toBe("first-story");
    expect(selectStories(bank, "What is your biggest achievement?", "We have classrooms.")?.fallback).toBe("lead");
  });

  it("treats 'your approach to' a hard topic as a view, not a hard moment", () => {
    expect(viewKind("What is your approach to conflict?")).toBe("view");
    expect(viewKind("What is your philosophy on mistakes?")).toBe("view");
  });

  it("does not count 'anything' as something a failure question names", () => {
    expect(failureFit("Tell us about anything that went wrong.", [])?.named).toEqual([]);
  });
});

describe("markdown that is not prose", () => {
  it.each([
    ["I set up a [calendar](https://example.org/rota).", "I set up a calendar."],
    ["I set up a [calendar][rota].", "I set up a calendar."],
    ["I drew a chart ![chart](c.png) of it.", "I drew a chart of it."],
    ["I drew ![chart][c] it.", "I drew it."],
    ["I cut costs.[^1]", "I cut costs."],
    ["I cut costs by ~~£3k~~ £5k.", "I cut costs by £5k."],
    ["See <https://example.org> now.", "See https://example.org now."],
    ["I wrote <b>this</b> fast.<br/>", "I wrote this fast."],
  ])("strips %s", (input, output) => expect(inlineText(input)).toBe(output));

  it("leaves out HTML comments, quotes, tables, footnote and link definitions, rules and code blocks", () => {
    const bank = [
      "## Rota", "", "<!-- private note: salary 50k -->", "I replaced the sheet with a shared calendar.",
      "> \"I can't book a class\" said a member.", "", "| Year | Saving |", "|---|---|", "| 2022 | £3k |", "",
      "<!--", "a note over", "two lines -->", "```", "SELECT * FROM shifts;", "```", "~~~~", "~~~ inner", "~~~~",
      "---", "* * *", "[^1]: Source: a report.", "[site]: https://example.org", "", "- [ ] I trained 12 leads.",
    ].join("\n");
    expect(parseStoryBank(bank)[0]?.sentences).toEqual(["I replaced the sheet with a shared calendar.", "I trained 12 leads."]);
  });

  it("drops an unclosed comment to the end of the file", () => {
    expect(parseStoryBank("## A\n\nI ran a stall.\n<!-- draft notes\nI sold 40 boxes.\n")[0]?.sentences).toEqual(["I ran a stall."]);
  });

  it("keeps sentences that merely mention arrows or pipes inside a line", () => {
    expect(parseStoryBank("## A\n\nI cut wait times from > 2 weeks to 3 days.\n")[0]?.sentences).toEqual(["I cut wait times from > 2 weeks to 3 days."]);
  });
});

describe("speed on a long story", () => {
  it("drafts a 6,000-sentence story whose only match is its last sentence in under 3 s", () => {
    const bank = `## Big\n\n${Array.from({ length: 6000 }, (_, i) => `Item ${i} was handled here.`).join(" ")} I cut costs by £5k.\n`;
    const t = Date.now();
    const a = draftAnswer(bank, "Tell us about cutting costs.", { maxWords: 120, bannedWords: [] });
    expect(Date.now() - t).toBeLessThan(3000);
    expect(a?.text).toContain("I cut costs by £5k.");
  });
});

describe("noun-led openers", () => {
  it("never opens a draft mid-story on 'The ...'", () => {
    expect(standsAlone("The line was not live for nine days.")).toBe(false);
    expect(standsAlone("Then line was fixed.")).toBe(false);
  });

});

describe("each related-word group links a question to a story on its own", () => {
  it.each([
    ["How have you reduced spending?", "I saved £5k on paper."],
    ["How have you grown revenue?", "Upsell deals rose by 20%."],
    ["Tell us about your analytics work.", "I built a dashboard for the board."],
    ["How have you improved a workflow?", "I wrote a checklist for handoffs."],
    ["How have you worked with stakeholders?", "I ran meetings between departments."],
    ["How have you supported clients?", "I answered customers within a day."],
    ["Tell us about negotiating.", "I switched supplier for paper."],
    ["Tell us about your leadership.", "I managed four people."],
    ["Tell us about a conference.", "I staffed a booth at an expo."],
    ["How have you mentored people?", "I coached four juniors."],
    ["Tell us about something you built.", "I launched an app."],
    ["Tell us about a fundraising success.", "I won a grant of £40k."],
    ["How have you made a website accessible?", "I fixed every WCAG issue on our site."],
    ["How have you improved retention?", "Dropout fell to 15%."],
    ["How have you helped newcomers?", "I wrote an induction pack."],
  ])("%s -> %s", (question, text) => {
    const picked = selectStories(parseStoryBank(`## Story\n\n${text}\n`), question);
    expect(picked?.matched.join(" ")).toContain("related:");
  });
});

describe("failure words in a story's text (round 19)", () => {
  it("does not answer 'a failed launch you led' from a story whose site merely failed checks", () => {
    const bank = parseStoryBank("## Accessibility\n\nOur booking site failed basic checks. I fixed 37 issues.\n");
    expect(selectStories(bank, "Tell us about a failed product launch you led.")).toBeNull();
    expect(selectStories(bank, "Tell us about checks that failed on a site.")?.pick.story.title).toBe("Accessibility");
  });

  it.each(["Tell us about a time you failed an audit.", "Tell us about when you fail an audit."])(
    "treats '%s' as your own failure even when a story's audit failed",
    (question) => expect(selectStories(parseStoryBank("## Audit\n\nOur audit failed in March. I fixed the ledger.\n"), question)).toBeNull(),
  );
});

describe("choosing the run of sentences (round 19)", () => {
  it("when nothing fits, keeps the shortest run even if a longer one comes later", () => {
    const bank = "## Costs\n\nCosts fell by a third.\n\nI cut costs across all twelve depots last year.\n";
    expect(draftAnswer(bank, "Tell us about costs.", { maxWords: 3, bannedWords: [] })?.text).toBe("Costs fell by a third.");
  });

  it("scores a run on its own sentences, not on those before it", () => {
    const bank = "## Paper\n\nI cut supplier costs.\n\nWe saw costs fall.\n\nWe moved office later in the year and hired more staff for the shop.\n";
    expect(draftAnswer(bank, "How have you cut supplier costs?", { maxWords: 5, bannedWords: [] })?.text).toBe("I cut supplier costs.");
  });

  it("stops each run once it is over the limit (25,000 matching sentences in under 3 s)", () => {
    const bank = `## Big\n\n${Array.from({ length: 25_000 }, (_, i) => `I cut costs ${i}.`).join(" ")}\n`;
    const t = Date.now();
    draftAnswer(bank, "Tell us about cutting costs.", { maxWords: 120, bannedWords: [] });
    expect(Date.now() - t).toBeLessThan(3000);
  });
});

describe("only a sentence about what you did, or a dated one, opens a draft mid-story (round 20)", () => {
  it.each([
    "Doing so meant we ordered little and often.", "Two weeks in, the front desk stopped making calls.", "None of the records were lost.",
    "Shortly afterwards we grew.", "Subsequently we grew.", "Similarly, sales grew.", "In addition, sales grew.", "Within a fortnight we grew.",
    "Twelve months on, sales grew.", "An inspector spotted the gap.", "Theatre sales grew.", "After school I ran a club.",
    "Sales grew by 20%.", "I fixed it.", "We did that again.", "Our team also grew.", "I then hired two staff.", "We did it instead.",
    "My manager was pleased too.", "In the end we grew.", "In 20 days we grew.",
  ])("blocks: %s", (sentence) => expect(standsAlone(sentence)).toBe(false));

  it.each([
    "I cut costs by 20%.", "I'm proud of the result.", "I've run the stall since 2021.", "We moved the office in March.", "We're now at 45 regulars.",
    "My first step was a survey.", "Our waiting list fell to 7 weeks.", "In 2023 I joined a charity.", "In March 2024 we opened a second site.",
    "Since 2021 I have run the stall.", "During early 2022 I rebuilt the rota.", "By 2024 we had 45 regulars.", "“I wrote the bid,” I said.",
    "I planned the move with the IT supplier.",
  ])("allows: %s", (sentence) => expect(standsAlone(sentence)).toBe(true));

  it("still lets a story's first sentence open, whatever it says", () => {
    const bank = "## Rota\n\nHelpline shifts went uncovered twice a week. Callers got a recorded message.\n";
    expect(draftAnswer(bank, "Tell us about helpline shifts.", OPTS)?.text.startsWith("Helpline shifts")).toBe(true);
  });
});

describe("reading markdown (round 20)", () => {
  const read = (md: string) => parseStoryBank(md).map((st) => [st.title, st.sentences]);
  it.each([
    ["an indented code block", "## A\n\nI cut costs by 10%.\n\n    SELECT * FROM costs;\n\nCosts fell.\n", [["A", ["I cut costs by 10%.", "Costs fell."]]]],
    ["a footnote definition over two lines", "## A\n\nI cut costs.\n\n[^1]: Source: a report\ncontinues on the next line.\n\nCosts fell.\n", [["A", ["I cut costs.", "Costs fell."]]]],
    ["strikethrough across a line break", "## A\n\nI cut ~~costs by\n20%~~ costs by 10%.\n", [["A", ["I cut costs by 10%."]]]],
    ["single-tilde strikethrough, keeping '~20%'", "## A\n\nI cut ~costs by 20%~ costs by ~10%.\n", [["A", ["I cut costs by ~10%."]]]],
    ["a table without a leading pipe", "## A\n\nBefore | After\n--- | ---\nPaper | Digital\n\nI cut costs.\n", [["A", ["I cut costs."]]]],
    ["an HTML block", "## A\n\n<details>\n<summary>Notes</summary>\nprivate stuff here\n</details>\n\nCosts fell.\n", [["A", ["Costs fell."]]]],
    ["HTML entities", "## A\n\nI cut costs &amp; waste &mdash; by 10%&#33;\n", [["A", ["I cut costs & waste — by 10%!"]]]],
    ["a link whose address has brackets", "## A\n\nI read [the guide](https://x.example/a_(b)) and cut costs.\n", [["A", ["I read the guide and cut costs."]]]],
    ["a byte-order mark and CRLF", "\uFEFF## A\r\n\r\nI cut costs.\r\n\r\n## B\r\n\r\nI hired.\r\n", [["A", ["I cut costs."]], ["B", ["I hired."]]]],
    ["zero-width and bidi characters", "## A\n\nI cut\u200b costs. \u202eI hired.\n", [["A", ["I cut costs.", "I hired."]]]],
    ["closing #s on a heading", "## Costs ##\n\nI cut costs.\n", [["Costs", ["I cut costs."]]]],
    ["a setext heading", "Costs\n-----\n\nI cut costs.\n", [["Costs", ["I cut costs."]]]],
    ["a # heading between stories", "## A\n\nI cut costs.\n\n# Part two\n\nIntro text.\n\n## B\n\nI hired.\n", [["A", ["I cut costs."]], ["B", ["I hired."]]]],
    ["a bold-only line, kept as its own sentence", "## A\n\n**Notes for myself**\nI cut costs.\n", [["A", ["Notes for myself.", "I cut costs."]]]],
    ["a tab-indented list", "## A\n\n\t- I cut costs.\n\t- Costs fell.\n", [["A", ["I cut costs.", "Costs fell."]]]],
    ["an unclosed code fence, which ends at the next story", "## A\n\nI cut costs.\n```\ncode\n## B\n\nI hired.\n", [["A", ["I cut costs."]], ["B", ["I hired."]]]],
    ["a comment opened inside a code fence", "## A\n\n```\n<!-- x\n```\n\nI cut costs.\n", [["A", ["I cut costs."]]]],
    ["a line straight after a quote (part of the quote)", "## A\n\n> a member said this\nand this.\n\nI cut costs.\n", [["A", ["I cut costs."]]]],
    ["escapes", "## A\n\nI cut costs by 5\\* 2.\n", [["A", ["I cut costs by 5* 2."]]]],
    ["terminal escapes and control characters", "## A\n\nI cut \u001b[31mcosts\u0007 by 10%.\n", [["A", ["I cut costs by 10%."]]]],
  ])("handles %s", (_label, md, expected) => expect(read(md)).toEqual(expected));

  it.each(["*a ", "[a](", "~a ", "~~a ", "[", "`a ", "<a ", "&amp ", "_a ", "![a](", "[^", "<!-- "])(
    "reads 180 KB of %j in under 2 s",
    (unit) => {
      const bank = `## Big\n\nI cut costs. ${unit.repeat(Math.floor(180_000 / unit.length))}\n`;
      const t = Date.now();
      draftAnswer(bank, "Tell us about costs.", OPTS);
      expect(Date.now() - t).toBeLessThan(2000);
    },
  );

  it("finds a story by its exact title before one that starts with it", () => {
    const stories = parseStoryBank("## Sales team\n\nI hired.\n\n## Sales\n\nI sold.\n");
    expect(findStory(stories, "Sales")?.title).toBe("Sales");
  });
});

describe("rules the round-20 mutation run found unguarded", () => {
  it.each([
    "I fixed its rota.", "I took this to finance.", "We rolled these out.", "I sent those back.", "I told him.", "I asked if he agreed.",
    "I asked if she agreed.", "I read his notes.", "I met her manager.", "I asked them.", "I read their notes.", "We asked if they agreed.", "We tried again.", "We used a van instead.", "I hired two staff too.",
  ])("never opens a draft mid-story on a sentence with a pronoun: %s", (sentence) => expect(standsAlone(sentence)).toBe(false));

  it.each([
    ["a table row with no delimiter row", "## A\n\n| Year | Saving |\n\nI cut costs.\n", ["I cut costs."]],
    ["indented code after a list has ended", "## A\n\n- I cut costs.\n\nCosts fell.\n\n    code here\n", ["I cut costs.", "Costs fell."]],
    ["a backslash line break", "## A\n\nI cut costs\\\nby 10%.\n", ["I cut costs by 10%."]],
    ["a digit after a tilde, which means 'about'", "## A\n\nI cut ~20% of waste~ in a year.\n", ["I cut ~20% of waste~ in a year."]],
    ["underscores inside words", "## A\n\nI joined on bin_id and loc_ in a year.\n", ["I joined on bin_id and loc_ in a year."]],
  ])("reads %s", (_label, md, expected) => expect(parseStoryBank(md)[0]?.sentences).toEqual(expected));

  it("reads a story title as markdown", () => {
    expect(parseStoryBank("## **Costs** [review](https://x.example)\n\nI cut costs.\n")[0]?.title).toBe("Costs review");
  });

  it("looks only so far ahead for a closing bracket (60,000 open brackets and one close, in under 2 s)", () => {
    const bank = `## Big\n\nI cut costs. ${"[a ".repeat(60_000)}]\n`;
    const t = Date.now();
    draftAnswer(bank, "Tell us about cutting costs.", OPTS);
    expect(Date.now() - t).toBeLessThan(2000);
  });

  it("gives up at once on a bracket that never closes (500,000 of them in under 1 s)", () => {
    const bank = `## Big\n\nI cut costs. ${"[".repeat(500_000)}\n`;
    const t = Date.now();
    draftAnswer(bank, "Tell us about cutting costs.", OPTS);
    expect(Date.now() - t).toBeLessThan(1000);
  });
});

describe("reading markdown without losing text (round 21)", () => {
  const read = (md: string) => parseStoryBank(md).map((st) => [st.title, st.sentences]);
  it.each([
    ["a wrapped line that starts with a year", "## Shop\n\nI planned the launch for March\n2024. Sales doubled.\n", [["Shop", ["I planned the launch for March 2024.", "Sales doubled."]]]],
    ["a wrapped year inside a list item", "## A\n\n- In\n  2023. I hired three staff.\n- I trained them.\n", [["A", ["In 2023.", "I hired three staff.", "I trained them."]]]],
    ["a list starting at 1 after a paragraph", "## A\n\nI did three things:\n1. I cut costs.\n2. I hired.\n", [["A", ["I did three things:", "I cut costs.", "I hired."]]]],
    ["later items of a list with any number", "## A\n\n7. I cut costs.\n8. I hired.\n", [["A", ["I cut costs.", "I hired."]]]],
    ["a comment marker inside a code span", "## A\n\nI removed every `<!--` note.\n\nI hired.\n\n## B\n\nI sold.\n", [["A", ["I removed every <!-- note.", "I hired."]], ["B", ["I sold."]]]],
    ["an inline comment that never closes", "## A\n\nI cut costs by 10%. <!-- TODO check\n\n## B\n\nI hired.\n", [["A", ["I cut costs by 10%."]], ["B", ["I hired."]]]],
    ["a closed inline comment", "## A\n\nI cut costs <!-- salary 50k --> by 10%.\n", [["A", ["I cut costs by 10%."]]]],
    ["an inline comment over a blank line", "## A\n\nI cut costs. <!-- note\n\nstill private\n\nmore --> Costs fell.\n\nI hired.\n", [["A", ["I cut costs.", "Costs fell.", "I hired."]]]],
    ["a comment block that never closes", "## A\n\nI cut costs.\n\n<!--\nprivate\n\n## B\n\nI hired.\n", [["A", ["I cut costs."]], ["B", ["I hired."]]]],
    ["a paragraph that opens with an inline tag", "## Pricing\n\n<b>Result:</b> I raised prices by 5%.\n", [["Pricing", ["Result: I raised prices by 5%."]]]],
    ["a block-level HTML tag", "## A\n\n<div>\nhidden\n</div>\n\nI cut costs.\n", [["A", ["I cut costs."]]]],
    ["a tag alone on its line", "## A\n\n<span>\nhidden\n\nI cut costs.\n", [["A", ["I cut costs."]]]],
    ["a line break tag between sentences", "## A\n\nI answered queries.<br>We answered faster.<br/>\n", [["A", ["I answered queries.", "We answered faster."]]]],
    ["an email autolink", "## A\n\nI set up <help@example.com> for queries.\n", [["A", ["I set up help@example.com for queries."]]]],
    ["wikilinks", "## A\n\nI worked with [[Collections team]] and [[Page|the shop]].\n", [["A", ["I worked with Collections team and the shop."]]]],
    ["prose straight after a table", "## A\n\n| a | b |\n|---|---|\n| 1 | 2 |\nI migrated the data.\n", [["A", ["I migrated the data."]]]],
    ["a rule straight after a result", "## A\n\nI cut costs. Costs fell by 10%.\n---\n## B\n\nI hired.\n", [["A", ["I cut costs.", "Costs fell by 10%."]], ["B", ["I hired."]]]],
    ["a rule after a multi-line paragraph", "## A\n\nI cut costs\nby 10%\n---\nI hired.\n", [["A", ["I cut costs by 10%.", "I hired."]]]],
    ["a fence closed only by a shorter fence", "## A\n\nI cut costs.\n````\ncode\n```\n\n## B\n\nI hired.\n", [["A", ["I cut costs."]], ["B", ["I hired."]]]],
    ["a block-level tag straight after a sentence", "## A\n\nI cut costs.\n<details>\nhidden\n</details>\n", [["A", ["I cut costs."]]]],
    ["a comment on its own lines, with text after it", "## A\n\n<!-- private\nnote --> I cut costs.\n", [["A", ["I cut costs."]]]],
    ["a non-breaking space entity", "## A\n\nI cut costs by&nbsp;10%.\n", [["A", ["I cut costs by 10%."]]]],
    ["a pound entity", "## A\n\nI saved &pound;5k.\n", [["A", ["I saved £5k."]]]],
    ["a link whose text spans a parenthesis and a line", "## A\n\nI read [the guide (v2)\nin full](https://x.example/a) and cut costs.\n", [["A", ["I read the guide (v2) in full and cut costs."]]]],
  ])("handles %s", (_label, md, expected) => expect(read(md)).toEqual(expected));

  it("lists stories left with nothing to draft from", () => {
    expect(emptyStories("## A\n\n```\ncode\n```\n\n## B\n\nI hired.\n\n## C\n\n> a quote\n")).toEqual(["A", "C"]);
  });

  it.each(["```\n", "~~~\n", "<!--\n\n", "<div>\n\n", "2024.\n", "- a\n  2023. b\n", "x\n---\n", "| a |\n|---|\n"])(
    "reads 180 KB of lines like %j in under 2 s",
    (unit) => {
      const bank = `## Big\n\nI cut costs.\n\n${unit.repeat(Math.floor(180_000 / unit.length))}`;
      const t = Date.now();
      draftAnswer(bank, "Tell us about costs.", OPTS);
      expect(Date.now() - t).toBeLessThan(2000);
    },
  );

  it("drafts the sentence a failure story shares with the question, even at a tight limit", () => {
    const bank = "## Failed office move\n\nI was moving our office across town. I booked the vans early. I missed the deadline for a parking permit. We moved a week late.\n";
    expect(draftAnswer(bank, "Tell us about a time you missed a deadline.", { maxWords: 9, bannedWords: [] })?.text).toBe("I missed the deadline for a parking permit.");
  });

  it("needs a failure story to mention every other word the question names", () => {
    const bank = parseStoryBank("## Failed loan\n\nI missed the deadline for a form. The loan was delayed.\n");
    expect(failureFit("Tell us about a time you missed a deadline on a grant application.", bank)?.fitting).toEqual([]);
    expect(failureFit("Tell us about a time you missed a deadline on a loan.", bank)?.fitting.map((st) => st.title)).toEqual(["Failed loan"]);
    expect(selectStories(bank, "Tell us about a time you missed a deadline on a grant application.")).toBeNull();
  });
});

describe("blocks inside list items, and lists after quotes (round 22)", () => {
  const read = (md: string) => parseStoryBank(md).map((st) => [st.title, st.sentences]);
  it.each([
    ["a list straight after a quote", "## C\n\nI redesigned checkout.\n\n> \"Too many fields\"\n- I cut the form to 6 fields.\n- Conversion rose by 22%.\n", [["C", ["I redesigned checkout.", "I cut the form to 6 fields.", "Conversion rose by 22%."]]]],
    ["a heading straight after a quote", "## C\n\n> Feedback\n### Result\nWe saved £5k.\n", [["C", ["We saved £5k."]]]],
    ["a fence and a rule straight after quotes", "## C\n\n> a\n```\ncode\n```\nWe saved £5k.\n\n> b\n---\nI hired.\n", [["C", ["We saved £5k.", "I hired."]]]],
    ["a quote inside a list item", "## S\n\n- I ran a survey of 200 customers.\n- > Customer said: the old manager was rude\n- Scores rose by 10 points.\n", [["S", ["I ran a survey of 200 customers.", "Scores rose by 10 points."]]]],
    ["a fenced block indented under a list item", "## D\n\n- I wrote a clean-up script:\n\n    ```sql\n    DELETE FROM customers;\n    ```\n\n- Run time fell by 40%.\n", [["D", ["I wrote a clean-up script:", "Run time fell by 40%."]]]],
    ["indented code inside a list item", "## D\n\n- I wrote a script.\n\n        rm -rf tmp\n\n- Run time fell.\n", [["D", ["I wrote a script.", "Run time fell."]]]],
    ["a paragraph inside a list item after a blank line", "## D\n\n- I wrote a script.\n\n  It ran nightly.\n- Run time fell.\n", [["D", ["I wrote a script.", "It ran nightly.", "Run time fell."]]]],
    ["a nested list", "## D\n\n- I led the move:\n  - I booked vans.\n  - I sorted desks.\n- We moved in a day.\n", [["D", ["I led the move:", "I booked vans.", "I sorted desks.", "We moved in a day."]]]],
    ["a lazy line under a list item", "## D\n\n- I wrote a script that\nran nightly.\n- Run time fell.\n", [["D", ["I wrote a script that ran nightly.", "Run time fell."]]]],
    ["a comment across list lines", "## R\n\n- I did D. <!-- private\n- secret item\n-->\n- We saved £5k.\n", [["R", ["I did D.", "We saved £5k."]]]],
    ["a comment across a quote and a list, keeping text after it", "## R\n\n> a <!-- x\n- secret\n--> b\n\nI hired.\n", [["R", ["b.", "I hired."]]]],
    ["a bold line inside a paragraph", "## R\n\nI rebuilt the refund flow.\n**Refunds now take 2 days instead of 14.**\n", [["R", ["I rebuilt the refund flow.", "Refunds now take 2 days instead of 14."]]]],
    ["a bold line with a full stop on its own", "## R\n\n**Refunds now take 2 days.**\n\nI rebuilt the flow.\n", [["R", ["Refunds now take 2 days.", "I rebuilt the flow."]]]],
    ["a bold line with no full stop inside a paragraph", "## R\n\nI rebuilt the refund flow\n**so refunds take 2 days**\n", [["R", ["I rebuilt the refund flow so refunds take 2 days."]]]],
    ["an item whose text starts four columns in, with a paragraph after a blank line", "## D\n\n1.  I wrote a script.\n\n    It ran nightly.\n", [["D", ["I wrote a script.", "It ran nightly."]]]],
    ["a tab-indented code block", "## A\n\nI cut costs.\n\n\tcode here\n", [["A", ["I cut costs."]]]],
    ["an empty item marker inside a quote's lazy lines", "## A\n\n> quoted\n-\nstill quoted\n\nI hired.\n", [["A", ["I hired."]]]],
    ["a tab-indented item under a list", "## D\n\n- I led the move:\n\t- I booked vans.\n", [["D", ["I led the move:", "I booked vans."]]]],
  ])("handles %s", (_label, md, expected) => expect(read(md)).toEqual(expected));
});

describe("deep nesting (round 22)", () => {
  it.each([
    ["90,000 list markers on one line", `## A\n\nI cut costs.\n\n${"- ".repeat(90_000)}x\n`],
    ["a 2,000-step staircase of nested items", `## A\n\nI cut costs.\n\n${Array.from({ length: 2000 }, (_, i) => `${" ".repeat(i * 2)}- I cut costs ${i}.`).join("\n")}\n`],
  ])("reads %s in under 2 s", (_label, bank) => {
    const t = Date.now();
    draftAnswer(bank, "Tell us about costs.", OPTS);
    expect(Date.now() - t).toBeLessThan(2000);
  });

  it("reads list items as their own documents eight levels deep, and deeper lines as text", () => {
    expect(parseStoryBank(`## A\n\n${"- ".repeat(8)}I cut costs.\n`)[0]?.sentences).toEqual(["I cut costs."]);
    expect(parseStoryBank(`## A\n\n${"- ".repeat(9)}I cut costs.\n`)[0]?.sentences).toEqual(["- I cut costs."]);
  });
});

describe("round-22 review fixes", () => {
  const read = (md: string) => parseStoryBank(md).map((st) => [st.title, st.sentences]);
  it.each([
    ["a comment after an unclosed ``` divider", "## A\n\nI did a thing.\n```\n## B\n\nI led a team of 5. <!-- private: I nearly quit --> Sales rose 20%.\n", [["A", ["I did a thing."]], ["B", ["I led a team of 5.", "Sales rose 20%."]]]],
    ["a comment after an unclosed ~~~ divider", "## A\n\nI did.\n~~~\n## B\n\nI cut costs by 10%. <!-- salary £31k -->\n", [["A", ["I did."]], ["B", ["I cut costs by 10%."]]]],
    ["a comment after an indented fence line", "## A\n\n    ```\nI cut costs. <!-- private -->\n", [["A", ["I cut costs."]]]],
    ["a comment inside a fence under a list item", "## A\n\n- I wrote:\n\n    ```\n    <!-- in code -->\n    ```\n- I cut costs. <!-- private\nnote -->\n", [["A", ["I wrote:", "I cut costs."]]]],
    ["a fenced comment that closes, then prose", "## A\n\n```\n<!-- a\nb -->\n```\nI cut costs.\n", [["A", ["I cut costs."]]]],
    ["a label in brackets with a colon, as prose", "## A\n\n[Update]: I launched the app in May.\nIt reached 5,000 users.\n", [["A", ["[Update]: I launched the app in May.", "It reached 5,000 users."]]]],
    ["a one-word label in brackets", "## A\n\n[Result]: Done.\n", [["A", ["[Result]: Done."]]]],
    ["link definitions with addresses", "## A\n\nI cut costs.\n\n[site]: https://x.example \"Site\"\n[b]: /path\n[c]: <x y>\n[d]: #top\n", [["A", ["I cut costs."]]]],
    ["a bold-only result paragraph", "## A\n\nI rebuilt checkout.\n\n**Conversion rose 22% in a month**\n", [["A", ["I rebuilt checkout.", "Conversion rose 22% in a month."]]]],
    ["plain labels, with a capital after each", "## A\n\nContext: the shop ran out of stock.\nWhat I did: I set reorder levels.\nResult: we never ran out again.\n", [["A", ["The shop ran out of stock.", "I set reorder levels.", "We never ran out again."]]]],
    ["plain labels that are not on the list", "## A\n\nNote: I cut costs.\nBudget: £2k.\n", [["A", ["Note: I cut costs.", "Budget: £2k."]]]],
    ["bold labels after a sentence, with a capital", "## A\n\nThe shop ran short. **Action:** we set reorder levels.\n", [["A", ["The shop ran short.", "We set reorder levels."]]]],
    ["a wrapped '# of' line inside a paragraph", "## A\n\nI tracked the\n# of orders each week.\n", [["A", ["I tracked the # of orders each week."]]]],
    ["an unclosed comment after an unclosed fence", "## A\n\nI did.\n```\n## B\n\nI cut costs. <!-- private note\n", [["A", ["I did."]], ["B", ["I cut costs."]]]],
    ["a fence that a shorter fence does not close", "## A\n\n````\n```\n<!-- code, not a comment\n````\nI cut costs. <!-- private -->\n", [["A", ["I cut costs."]]]],
    ["an unclosed comment inside a fence indented under a list item (read as a comment: privacy first)", "## A\n\n- I wrote:\n\n    ```\n    <!-- code\n    ```\n- I cut costs.\n\n## B\n\nI hired.\n", [["A", ["I wrote:"]], ["B", ["I hired."]]]],
    ["an unclosed comment, which runs past a fence to the next story", "## A\n\nI cut. <!-- x\n```\ncode\n```\nI hired.\n\n## B\n\nI sold.\n", [["A", ["I cut."]], ["B", ["I sold."]]]],
    ["a Situation label", "## A\n\nSituation: the shop ran short.\n", [["A", ["The shop ran short."]]]],
    ["a sentence that opens with a bracket", "## A\n\nI cut costs. (We saved £5k.)\n", [["A", ["I cut costs.", "(We saved £5k.)"]]]],
    ["a sentence ending in a closing quote", "## A\n\nThe team said “I cut costs.”\n", [["A", ["The team said “I cut costs.”"]]]],
    ["a blank line then text indented less than the item", "## A\n\n1.  I wrote a script.\n\n  It ran nightly.\n", [["A", ["I wrote a script.", "It ran nightly."]]]],
  ])("reads %s", (_label, md, expected) => expect(read(md)).toEqual(expected));

  it("reads one paragraph of 97,000 short lines in under 1 s", () => {
    const bank = `## A\n\nI a\n${"b\n".repeat(97_000)}`;
    const t = Date.now();
    parseStoryBank(bank);
    expect(Date.now() - t).toBeLessThan(1000);
  });

  it.each([
    ["12", "I cut costs by 120%.", false],
    ["12", "I cut costs by 1.12 times.", false],
    ["12", "I cut costs by 3,12 units.", false],
    ["12", "I cut costs by 12%.", true],
    ["1.5", "I cut costs by £1.5m.", true],
  ])("finds %s in '%s': %s, only where it stands alone", (figure, bank, passed) => {
    expect(numbersTraceable(`I cut ${figure}.`, bank).passed).toBe(passed);
  });

  it.each([
    "Tell us about a mistake you made and how you fixed it.", "Describe a mistake you made. What happened?", "Tell us about a mistake and how you put it right.",
    "Describe a mistake you made and what you did next.", "Tell us about a mistake and what you changed afterwards.", "Tell us about a mistake and how you corrected it.",
    "Tell us about a mistake and how it was resolved.",
  ])("needs no other word from a failure story for: %s", (question) => {
    expect(failureFit(question, [])?.named).toEqual([]);
  });

  it("still needs a failure story to mention a real topic: 'under pressure'", () => {
    expect(failureFit("Tell us about a mistake you made under pressure.", [])?.named).toEqual(["pressure"]);
  });

  it.each([
    ["membership", "members"], ["leadership", "leader"], ["partnerships", "partner"], ["internship", "interns"],
  ])("matches %s and %s", (a, b) => expect(wordsMatch(a, b)).toBe(true));
});

describe("round-23 review fixes", () => {
  const read = (md: string) => parseStoryBank(md).map((st) => [st.title, st.sentences]);
  it.each([
    ["a story commented out whole, headings and all", "## A\n\nI cut costs.\n\n<!--\nOld story:\n\n## Fallout\n\nI told the director her plan would fail.\n-->\n\n## B\n\nI hired.\n", [["A", ["I cut costs."]], ["B", ["I hired."]]]],
    ["a commented-out top-level heading with text after the comment", "## A\n\nI cut. <!-- note\n# Notes to self\nprivate\n--> Costs fell.\n", [["A", ["I cut.", "Costs fell."]]]],
    ["an Obsidian comment", "## A\n\nI recruited 30 ushers. %% two were my cousins %%\nWe staffed every show.\n", [["A", ["I recruited 30 ushers.", "We staffed every show."]]]],
    ["a comment opened after a fence line indented inside a paragraph", "## A\n\nI did a thing.\n    ```\nI cut costs. <!-- private salary 50k\n\n## B\n\nI hired.\n", [["A", ["I did a thing.", "I cut costs."]], ["B", ["I hired."]]]],
    ["a pre block with a blank line inside", "## A\n\n<pre>\nvar x = 1;\n\nvar y = \"SECRET\";\n</pre>\nI cut costs.\n", [["A", ["I cut costs."]]]],
    ["script, style and textarea blocks", "## A\n\n<script>\na\n\nb\n</script>\n<style>\nc\n\nd\n</style>\n<textarea>\ne\n\nf\n</textarea>\nI cut costs.\n", [["A", ["I cut costs."]]]],
    ["a details toggle with a blank line inside", "## A\n\nI added a desk.\n<details>\n<summary>Private</summary>\n\nStaff were paid late.\n\n</details>\nQueues fell.\n", [["A", ["I added a desk.", "Queues fell."]]]],
    ["a details toggle that never closes", "## A\n\nI added a desk.\n<details>\nprivate\n\n## B\n\nI hired.\n", [["A", ["I added a desk."]], ["B", ["I hired."]]]],
    ["a block-level div straight after a sentence", "## A\n\nI cut costs.\n<div>\nhidden\n</div>\n", [["A", ["I cut costs."]]]],
    ["a long link address", `## A\n\nI read [the guide](https://x.example/${"a".repeat(600)}) and cut costs.\n`, [["A", ["I read the guide and cut costs."]]]],
    ["a link address with an escaped bracket", "## A\n\nI read [the guide](https://x.example/a\\)b) and cut costs.\n", [["A", ["I read the guide and cut costs."]]]],
    ["a long single-tilde strike", "## A\n\nI cut ~costs by twenty five percent in a year~ costs by 10%.\n", [["A", ["I cut costs by 10%."]]]],
    ["a level-1 setext heading, which ends the story", "## A\n\nI cut costs.\n\nPart two\n========\n\nIntro.\n", [["A", ["I cut costs."]]]],
    ["hex entities", "## A\n\nI cut the team&#x2019;s costs.\n", [["A", ["I cut the team’s costs."]]]],
    ["a code span with edge spaces", "## A\n\nI used `` `npm ci` `` to cut build time.\n", [["A", ["I used `npm ci` to cut build time."]]]],
  ])("reads %s", (_label, md, expected) => expect(read(md)).toEqual(expected));

  it("names stories inside a comment and stories with a comment that never closes", () => {
    const bank = "## A\n\nI cut. <!-- x\n\n## B\n\nI hired.\n\n<!--\n## Old\n\nGone.\n-->\n";
    expect(commentNotes(bank)).toEqual({ hidden: ["Old"], unclosed: ["A"] });
  });

  it("drafts a failure story from its start and with a matching sentence, even at a tight limit", () => {
    const bank = "## Lessons learned: missed compliance date\n\nI missed a compliance deadline for our annual filing.\nWe paid a £500 late fee.\nI moved every compliance date into one tracker with reminders two weeks ahead.\nWe have not missed a date since.\n";
    expect(draftAnswer(bank, "Describe a time you missed a deadline.", { maxWords: 12, bannedWords: [] })?.text).toBe("I missed a compliance deadline for our annual filing.");
    expect(draftAnswer(bank, "Tell us about a mistake you made and how you fixed it.", { maxWords: 20, bannedWords: [] })?.text.startsWith("I missed a compliance deadline")).toBe(true);
  });

  it.each([
    "What is the biggest mistake you have made in your career?", "Tell us about a professional mistake.", "Tell us about a mistake at your job and how it was sorted.",
    "Describe a mistake in your last role.",
  ])("needs no other word from a failure story for: %s", (question) => expect(failureFit(question, [])?.named).toEqual([]));

  it("never opens a draft mid-story on 'We did the same...'", () => expect(standsAlone("We did the same at the second venue.")).toBe(false));
});

describe("question kinds (round 20)", () => {
  it("answers 'reduced missed appointments' as an ordinary question", () => {
    const bank = parseStoryBank("## Reminders\n\nI set up reminder texts. Missed appointments fell by half.\n");
    expect(selectStories(bank, "Tell us about a time you reduced missed appointments.")?.pick.story.title).toBe("Reminders");
    expect(failureFit("Tell us about a time you reduced missed appointments.", bank)).toBeNull();
  });

  it("calls culture and values a topic, not a hard moment", () => {
    expect(viewKind("Describe a time you improved team culture.")).toBe("topic");
    expect(viewKind("Tell us about your values.")).toBe("hard-moment");
    expect(viewKind("How do you build culture?")).toBe("view");
    expect(viewKind("Describe a conflict in your team.")).toBe("hard-moment");
  });
});

describe("round-14 review fixes", () => {
  it.each([
    "Then we grew.", "After that we grew.", "Afterwards we grew.", "As a result we grew.", "So we grew.", "But we grew.",
    "And we grew.", "Yet we grew.", "Still we grew.", "Again we grew.", "Later we grew.", "Meanwhile we grew.",
    "Next we grew.", "Finally we grew.", "Eventually we grew.", "Since then every campaign is checked.",
    "From then on we grew.", "By then we grew.", "In the end we grew.", "By the end we grew.",
    "The new process cut errors.", "The same team grew.", "The change cut errors.", "The changes cut errors.",
    "The result was clear.", "The results were clear.", "The effect was clear.", "The effects were clear.",
    "The rest followed.", "The fix held.", "The move worked.", "The outcome was clear.", "The outcomes were clear.",
    "The switch worked.", "He signed.", "She signed.", "We paid him.", "His team grew.", "Her team grew.",
    "Errors also fell.", "It worked.", "They signed.", "Those sales grew.",
  ])("does not let a run open mid-story on: %s", (sentence) => {
    expect(standsAlone(sentence)).toBe(false);
  });

  it("reads 'IT' in capitals as the department, not the pronoun", () => {
    expect(standsAlone("I planned the move with the IT supplier.")).toBe(true);
    expect(standsAlone("I planned it with the supplier.")).toBe(false);
  });

  it.each([
    ["I *really* cut costs.", "I really cut costs."],
    ["I _really_ cut costs.", "I really cut costs."],
    ["I __led__ the drive.", "I led the drive."],
    ["I **led** the drive.", "I led the drive."],
    ["I used `bin_id` and `sku_code`.", "I used bin_id and sku_code."],
    ["Keyed on bin_id and sku_code.", "Keyed on bin_id and sku_code."],
  ])("removes emphasis around words but keeps marks inside them: %s", (input, output) => {
    expect(stripEmphasis(input)).toBe(output);
  });

  it("does not let 'showed' or a split 'trade show' link a question to a story", () => {
    const stories = parseStoryBank("## Onboarding\n\nI added a daily stand-up for three teams. Onboarding fell to 12 days.\n");
    expect(selectStories(stories, "Tell us about a time you showed empathy.")).toBeNull();
  });
});

describe("round-12 review fixes", () => {
  it("drafts as many sentences as fit, even when the extra ones have no match", () => {
    const bank = "## Pop-up shop\n\nI ran a weekend pop-up staffed by 12 volunteers. I wrote the rota and a one-page guide. Every shift was covered and we sold out by Sunday.\n";
    const a = draftAnswer(bank, "Have you managed volunteers?", { maxWords: 40, bannedWords: [] });
    expect(a?.text).toBe("I ran a weekend pop-up staffed by 12 volunteers. I wrote the rota and a one-page guide. Every shift was covered and we sold out by Sunday.");
  });

  it("does not link 'managed' to 'manager' through the leadership words", () => {
    const stories = parseStoryBank("## Clinic\n\nMy manager asked me to cut the waiting list. It fell by half.\n");
    expect(selectStories(stories, "Have you managed volunteers?")).toBeNull();
  });
});

describe("round-11 review fixes", () => {
  const bank = `## Reporting overhaul

Our monthly board pack took four people a full week to assemble. Most of the time went on copying numbers between six spreadsheets. I mapped where every figure came from and agreed one source for each with finance. I then built a single workbook fed by those sources. The pack now takes half a day, and nobody retypes a number.

## Failed product launch

I led the launch of a budgeting feature for small shops. Two weeks after launch, only 3% of shops had used it. We rebuilt setup and relaunched. Use rose to 31% within two months.
`;

  it("drafts as many sentences as fit and keeps the result of a five-sentence story", () => {
    const a = draftAnswer(bank, "How have you simplified a reporting process?", { maxWords: 90, bannedWords: [] });
    expect(a?.text).toContain("The pack now takes half a day");
    expect(a?.text.split(/(?<=\.)\s+/).length).toBe(5);
  });

  it("answers 'a time you failed' from a story the user titled as a failure, and only then", () => {
    expect(selectStories(parseStoryBank(bank), "Tell us about a time you failed and what you learned.")?.pick.story.title).toBe("Failed product launch");
    const noFailure = parseStoryBank("## Failure prediction\n\nI predicted pump failures. Stops fell by 30%.\n");
    expect(selectStories(noFailure, "Tell us about a time you failed.")).toBeNull();
  });

  it("ignores 'worked' as a framing verb", () => {
    const stories = parseStoryBank("## Reporting\n\nI worked on the board pack. It took half a day.\n");
    expect(selectStories(stories, "Have you worked with a charity?")).toBeNull();
  });
});

describe("round-10 review fixes", () => {
  const bank = `## Refunds

Refunds were taking ten days and customers kept chasing us. I mapped every step and found two approvals nobody needed. I took that to our operations lead with the numbers. We rolled that out in March, and refunds now take three days.

## Pop-up shop

I ran a weekend pop-up shop staffed by 12 volunteers. My manager asked me to plan it.
`;

  it("never opens a draft on 'I took that...' or 'We rolled that out...', at any limit", () => {
    for (const maxWords of [90, 40, 30, 20]) {
      const a = draftAnswer(bank, "How have you sped up refunds?", { maxWords, bannedWords: [] });
      expect(a?.text.startsWith("I took that")).toBe(false);
      expect(a?.text.startsWith("We rolled that")).toBe(false);
    }
  });

  it("does not treat 'manager' as the same word as 'managed'", () => {
    expect(wordsMatch("managed", "manager")).toBe(false);
    expect(wordsMatch("managed", "manage")).toBe(true);
    expect(selectStories(parseStoryBank(bank), "Have you managed volunteers?")?.pick.story.title).toBe("Pop-up shop");
  });
});

describe("round-9 review fixes", () => {
  it("treats 'that' as pointing back when it ends a clause or follows a question word or verb", () => {
    expect(standsAlone("My manager asked me to shorten that.")).toBe(false);
    expect(standsAlone("Finance wanted me to find out why that kept happening.")).toBe(false);
    expect(standsAlone("Because of that, we moved.")).toBe(false);
    expect(standsAlone("I wrote a harness that compared exports.")).toBe(false);
  });

  it("never opens a draft on a sentence that points back with 'that'", () => {
    const bank = "## Disputes\n\n**Situation:** Customers disputed 1 in 10 invoices.\n**Task:** Finance wanted me to find out why that kept happening.\n**Action:** I traced 200 disputes to unclear line items.\n**Result:** Disputes fell to 1 in 40.\n";
    for (const maxWords of [90, 40, 30, 20]) {
      const a = draftAnswer(bank, "Tell us about reducing invoice disputes.", { maxWords, bannedWords: [] });
      expect(a?.text.startsWith("Finance wanted")).toBe(false);
    }
  });

  it("does not put ordinary words into a related-word group through endings like -er and -ly", () => {
    const stories = parseStoryBank(readFileSync(new URL("../../examples/jobs/story-bank.md", import.meta.url), "utf8"));
    expect(selectStories(stories, "Tell us about a time you had to learn something quickly.")).toBeNull();
    expect(selectStories(stories, "Tell us about handling an emergency at short notice.")).toBeNull();
  });

  it("treats something the user did wrong as a hard moment, even when a story uses the word", () => {
    const stories = parseStoryBank("## Pumps\n\nI used sensor data to predict pump failures. Nightly failures fell by 30%.\n");
    expect(selectStories(stories, "Tell us about a time you failed.")).toBeNull();
    expect(viewKind("Tell us about a time you failed.", stories)).toBe("hard-moment");
    expect(viewKind("Describe a time you dealt with a difficult customer.", stories)).toBe("hard-moment");
    expect(viewKind("What is your leadership style?", stories)).toBe("view");
    expect(viewKind("Tell us about pump failures you predicted.", stories)).toBeNull();
  });

  it("lists each question word once in Matched on", () => {
    const bank = readFileSync(new URL("../../examples/jobs/story-bank.md", import.meta.url), "utf8");
    const a = draftAnswer(bank, "Tell us about a time you renegotiated contracts to save money", OPTS);
    const asked = (a?.matched ?? []).map((m) => m.split(" ")[0]);
    expect(new Set(asked).size).toBe(asked.length);
  });
});

describe("round-8 review fixes", () => {
  it("drafts the shortest run with a match when nothing fits a tight limit", () => {
    const bank = `## Hiring\n\nI hired six salespeople for the new London office over one busy quarter while the team was still small and stretched. They were interviewed by two people each and given a written sales exercise. All six were still with us after two years.\n`;
    const a = draftAnswer(bank, "How have you hired salespeople?", { maxWords: 10, bannedWords: [] });
    expect(a?.text).toBe("I hired six salespeople for the new London office over one busy quarter while the team was still small and stretched.");
  });

  it("keeps a four-part STAR story's result when the whole story fits", () => {
    const bank = `## Churn\n\n**Situation:** Customers were leaving at 6% a month.\n**Task:** I was asked to fix the top cause.\n**Action:** I interviewed 40 customers who left.\n**Result:** Monthly churn fell to 3.4%.\n`;
    const a = draftAnswer(bank, "How have you reduced customer churn?", { maxWords: 90, bannedWords: [] });
    expect(a?.text).toContain("Monthly churn fell to 3.4%.");
  });

  it("does not let the shared-word discount hide the only match in a small bank", () => {
    const bank = `## Territory\n\nSales grew by 42% in my first year.\n\n## Pricing\n\nI capped discounts for every sales rep.\n\n## Hiring\n\nI hired four reps.\n`;
    expect(selectStories(parseStoryBank(bank), "How have you grown revenue?")).not.toBeNull();
  });
});

describe("STAR-format banks", () => {
  it("splits sentences that start with markdown and drops the labels like list markers", () => {
    const [story] = parseStoryBank(`## Returns

**Situation:** Returns took 21 days.
**Task:** I was asked to halve that.
**Action:** I split returns into three lanes.
**Result:** Processing fell to 8 days.
`);
    expect(story?.sentences).toEqual(["Returns took 21 days.", "I was asked to halve that.", "I split returns into three lanes.", "Processing fell to 8 days."]);
  });

  it("handles labels inside one paragraph, italic labels and a sentence that starts with code", () => {
    const [a] = parseStoryBank("## A\n\n**Situation:** Suppliers waited. **Action:** `ERP` records came from one form. **Result:** Set-up fell to 9 days.\n");
    expect(a?.sentences).toEqual(["Suppliers waited.", "ERP records came from one form.", "Set-up fell to 9 days."]);
    const [b] = parseStoryBank("## B\n\n_Situation:_ No training.\n_Result:_ Turnover fell.\n");
    expect(b?.sentences).toEqual(["No training.", "Turnover fell."]);
  });

  it("keeps a STAR draft within the word limit", () => {
    const bank = `## Returns\n\n**Situation:** Returns were taking 21 days to process at our main warehouse.\n**Task:** I was asked to halve that before peak season.\n**Action:** I split returns into three lanes by condition and added a daily count.\n**Result:** Processing time fell to 8 days.\n`;
    for (const maxWords of [40, 20]) {
      const a = draftAnswer(bank, "How have you sped up returns processing?", { maxWords, bannedWords: [] });
      expect(a?.checks.find((c) => c.id === "word-limit")?.passed).toBe(true);
      expect(a?.text).not.toContain("Situation:");
    }
  });
});

describe("splitProse", () => {
  it("does not end a sentence at an abbreviation, an initial or before a lower-case word", () => {
    expect(splitProse("I worked with Dr. Example on it. It took 3 weeks.")).toEqual(["I worked with Dr. Example on it.", "It took 3 weeks."]);
    expect(splitProse("Trained 60 volunteers, e.g. in stock sorting. Sales rose.")).toEqual(["Trained 60 volunteers, e.g. in stock sorting.", "Sales rose."]);
    expect(splitProse("Funded in round one, i.e. without a resubmission.")).toHaveLength(1);
    expect(splitProse("Led by J. Example. Then it grew.")).toEqual(["Led by J. Example.", "Then it grew."]);
  });

  it("never cuts a sentence at Ltd., Inc. or etc., even before a capital", () => {
    expect(splitProse("At Northwind Example Ltd. I replaced three ledgers. It worked.")).toEqual(["At Northwind Example Ltd. I replaced three ledgers.", "It worked."]);
    expect(splitProse("Launched in the U.K. and Ireland.")).toHaveLength(1);
  });

  it("still ends a sentence before a figure or a quote", () => {
    expect(splitProse("It cost £1.5m. 3 of them left.")).toEqual(["It cost £1.5m.", "3 of them left."]);
    expect(splitProse('Done! "Great," she said.')).toEqual(["Done!", '"Great," she said.']);
  });
});

describe("parseStoryBank wrapped lines", () => {
  it("joins a wrapped list item into one sentence and adds nothing in the middle", () => {
    const [story] = parseStoryBank("## Onboarding\n\n- Rebuilt the onboarding plan for new\n  starters, cutting ramp time from 9 weeks to 5.\n- Paired each starter with a buddy.\n");
    expect(story?.sentences).toEqual(["Rebuilt the onboarding plan for new starters, cutting ramp time from 9 weeks to 5.", "Paired each starter with a buddy."]);
  });

  it("splits a list item that holds two sentences", () => {
    const [story] = parseStoryBank("## Trip\n\n- Ran the budget. Came in under it.\n");
    expect(story?.sentences).toEqual(["Ran the budget.", "Came in under it."]);
  });
});

describe("plurals of short words", () => {
  it("count as the same word, so 'donor' alone can answer from 'donors'", () => {
    const bank = "## Donors\n\nIt brought in 3,000 new donors.\n\n## Shop\n\nI ran a shop.\n";
    expect(selectStories(parseStoryBank(bank), "How have you grown a donor base?")?.pick.story.title).toBe("Donors");
  });
});

describe("Matched on", () => {
  it("lists only words in the title or the drafted sentences", () => {
    const bank = "## Board work\n\nI chaired the trust's audit committee. It met monthly. It reported to the board. It cut audit findings by half.\n";
    const s = selectStories(parseStoryBank(bank), "Tell us about audit committee work.");
    const shown = (s?.pick.sentences ?? []).join(" ") + " Board work";
    for (const m of s?.matched ?? []) expect(shown.toLowerCase()).toContain(m.split(" (")[0]?.slice(0, 4));
  });
});

describe("parseStoryBank list items", () => {
  it("reads numbered lists as sentences without their numbers", () => {
    const [story] = parseStoryBank("## Hiring\n\n1. Ran 40 interviews for the engineering team.\n2) Built a scorecard.\n");
    expect(story?.sentences).toEqual(["Ran 40 interviews for the engineering team.", "Built a scorecard."]);
    const a = draftAnswer("## Hiring\n\n1. Ran 40 interviews for the engineering team.\n2. Built a scorecard.\n", "How many interviews did you run?", OPTS);
    expect(a?.text).toBe("Ran 40 interviews for the engineering team. Built a scorecard.");
  });
});

describe("answers read as one coherent story", () => {
  const example = readFileSync(new URL("../../examples/jobs/story-bank.md", import.meta.url), "utf8");
  const exampleStories = parseStoryBank(example);
  const questions = [
    "How have you used pricing to grow revenue?",
    "Tell us about a time you reduced costs",
    "Describe a time you fixed a slow onboarding process",
    "Give an example of building reporting for leadership",
    "Tell us about contracts you renegotiated and the revenue impact",
    "What did the leadership team use every week?",
  ];

  it("flags sentences that lean on an earlier one", () => {
    expect(standsAlone("I built the pricing model for the 2025 renewal round.")).toBe(true);
    expect(standsAlone("It covered 120 customer contracts.")).toBe(false);
    expect(standsAlone("Repricing those accounts added £210k of annual revenue.")).toBe(false);
    expect(standsAlone("The leadership team used it in every weekly review for 18 months.")).toBe(false);
    expect(standsAlone("The new process cut picking errors by 40%.")).toBe(false);
    expect(standsAlone("Errors in returns also fell.")).toBe(false);
  });

  it.each(questions)("never opens on a sentence that refers back: %s", (q) => {
    const pick = selectStories(exampleStories, q)?.pick;
    if (!pick) return;
    const all = pick.story.sentences;
    const at = all.indexOf(pick.sentences[0] ?? "");
    // Consecutive within the story, so every "it" and "those" still has its antecedent.
    expect(all.slice(at, at + pick.sentences.length)).toEqual(pick.sentences);
    if (at > 0) expect(standsAlone(pick.sentences[0] ?? "")).toBe(true);
  });

  it("keeps the pricing answer about pricing and keeps the sentence 'those accounts' points at", () => {
    const a = draftAnswer(example, "How have you used pricing to grow revenue?", OPTS);
    expect(a?.story).toBe("Pricing model");
    expect(a?.text).toContain("found 14 accounts");
    expect(a?.text).toContain("£210k");
    expect(a?.text).not.toContain("leadership team");
  });

  it("names what matched and flags a one-word match", () => {
    const strong = selectStories(exampleStories, "Tell us about renegotiated carrier contracts");
    expect(strong?.matched).toEqual(expect.arrayContaining(["carrier", "renegotiated"]));
    expect(strong?.weak).toBe(false);
    const weak = selectStories(exampleStories, "Tell us about your spreadsheets");
    expect(weak?.weak).toBe(true);
  });});

describe("numbersTraceable", () => {
  it("passes when every number, percentage and money amount is in the bank", () => {
    const c = numbersTraceable("I found 14 accounts, 15% low, worth £210k.", BANK);
    expect(c).toMatchObject({ id: "numbers-traceable", passed: true });
  });

  it("fails on a number the bank does not contain", () => {
    const c = numbersTraceable("I saved £90k and cut 15% of cost.", BANK);
    expect(c.passed).toBe(false);
    expect(c.detail).toContain("£90k");
    expect(c.detail).not.toContain("15%");
  });

  it("does not let 12 pass because the bank says 120 or 6 pass inside 16", () => {
    expect(numbersTraceable("12 people", "There were 120 people.").passed).toBe(false);
    expect(numbersTraceable("6 people", "There were 16 people.").passed).toBe(false);
  });

  it("does not keep a trailing comma on a figure", () => {
    expect(numbersIn("In Q3 2025, we grew 3,000 users, then 12.")).toEqual(["3", "2025", "3,000", "12"]);
  });

  it("finds percentages and money in numbersIn", () => {
    expect(numbersIn("Up 15% to £1.2m, 3 teams, $4,000.")).toEqual(["15%", "£1.2m", "3", "$4,000"]);
  });
});

describe("draftAnswer", () => {
  it("copies sentences from the bank and passes every check", () => {
    const a = draftAnswer(BANK, "How did you reduce the time spent on reporting?", OPTS);
    expect(a?.story).toBe("Reporting pack");
    expect(a?.text).toContain("It cut the Monday job from 6 hours to 45 minutes.");
    expect(a?.checks.map((c) => c.id)).toContain("numbers-traceable");
    expect(a?.checks.every((c) => c.passed)).toBe(true);
    const sentences = a?.text.split(/(?<=\.)\s+/) ?? [];
    expect(sentences.length).toBeGreaterThanOrEqual(2);
    expect(sentences.length).toBeLessThanOrEqual(4);
    for (const s of sentences) expect(BANK).toContain(s);
  });

  it("is deterministic", () => {
    const q = "A time you saved money";
    expect(draftAnswer(BANK, q, OPTS)).toEqual(draftAnswer(BANK, q, OPTS));
  });

  it("returns null when no story relates", () => {
    expect(draftAnswer(BANK, "Why do you like astronomy?", OPTS)).toBeNull();
  });

  it("reports a banned word that came from the story bank instead of hiding it", () => {
    const bank = "## Win\n\nI had a seamless launch for 5 clients. We kept 100% of them.\n";
    const a = draftAnswer(bank, "launch clients", OPTS);
    expect(a?.checks.find((c) => c.id === "banned-words")?.passed).toBe(false);
  });
});
