import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { draftAnswer, numbersIn, numbersTraceable, parseStoryBank, selectStories, standsAlone } from "../../src/draft/answer.ts";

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
    const picks = selectStories(stories, "Tell us about a time you improved revenue with pricing");
    expect(picks?.[0]?.story.title).toBe("Pricing model");
  });

  it("uses lead text appended to the question and at most two stories", () => {
    const picks = selectStories(stories, "Describe a result. Reporting pack carrier contracts");
    expect(picks?.map((p) => p.story.title)).toEqual(["Reporting pack", "Supplier review"]);
    expect(picks?.[1]?.sentences).toHaveLength(1);
  });

  it("returns null when nothing overlaps", () => {
    expect(selectStories(stories, "Why do you like astronomy?")).toBeNull();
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
  });

  it.each(questions)("never borrows a sentence that refers back into another story: %s", (q) => {
    const picks = selectStories(exampleStories, q) ?? [];
    for (const [i, pick] of picks.entries()) {
      const all = pick.story.sentences;
      const at = all.indexOf(pick.sentences[0] ?? "");
      // Consecutive within the story, so every "it" and "those" still has its antecedent.
      expect(all.slice(at, at + pick.sentences.length)).toEqual(pick.sentences);
      if (at > 0 || i > 0) expect(standsAlone(pick.sentences[0] ?? "")).toBe(true);
    }
  });

  it("keeps the pricing answer about pricing and keeps the sentence 'those accounts' points at", () => {
    const a = draftAnswer(example, "How have you used pricing to grow revenue?", OPTS);
    expect(a?.stories).toEqual(["Pricing model"]);
    expect(a?.text).toContain("found 14 accounts");
    expect(a?.text).toContain("£210k");
    expect(a?.text).not.toContain("leadership team");
  });

  it("adds a second story only when it shares at least two words with the question", () => {
    const one = selectStories(exampleStories, "How have you used pricing to grow revenue?");
    expect(one).toHaveLength(1);
    const two = selectStories(exampleStories, "Tell us about renegotiated carrier contracts and customer contracts pricing");
    expect(two?.length).toBe(2);
    expect(standsAlone(two?.[1]?.sentences[0] ?? "")).toBe(true);
  });
});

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

  it("finds percentages and money in numbersIn", () => {
    expect(numbersIn("Up 15% to £1.2m, 3 teams, $4,000.")).toEqual(["15%", "£1.2m", "3", "$4,000"]);
  });
});

describe("draftAnswer", () => {
  it("copies sentences from the bank and passes every check", () => {
    const a = draftAnswer(BANK, "How did you reduce the time spent on reporting?", OPTS);
    expect(a?.stories).toEqual(["Reporting pack"]);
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
