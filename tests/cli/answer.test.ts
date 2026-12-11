import { describe, expect, it } from "vitest";
import { FIXTURE_PIPELINE, harness, lead, memoryStore, tempDir } from "./helpers.ts";

const WITH_BANK = new URL("../fixtures/cli/with-story-bank.yml", import.meta.url).pathname;

describe("scout answer", () => {
  it("prints a draft, the stories used and the checks", async () => {
    const h = harness();
    expect(await h.run(["answer", "--pipeline", WITH_BANK, "--question", "Tell us how you saved money on suppliers"])).toBe(0);
    expect(h.stdout()).toContain("Saved £86k over twelve months.");
    expect(h.stdout()).toContain("Story used: Supplier review");
    expect(h.stdout()).toContain("Matched on: ");
    expect(h.stdout()).toContain("pass  numbers-traceable");
    expect(h.stdout()).toContain("pass  word-limit");
    expect(h.stdout()).toContain("Nothing was sent.");
  });

  it("uses the lead to pick a story for a general question, and says so", async () => {
    const h = harness();
    const store = memoryStore(tempDir(), {
      leads: [lead({ title: "Pricing Analyst", description: "Own the pricing model and revenue." })],
    });
    const code = await h.run(["answer", "--pipeline", WITH_BANK, "--question", "Describe a result you are proud of", "--lead", "ashby:kestrel"], { fileStore: () => store });
    expect(code).toBe(0);
    expect(h.stdout()).toContain("Lead: Kestrel Health: Pricing Analyst");
    expect(h.stdout()).toContain("Story used: Pricing model");
    expect(h.stdout()).toContain("£210k");
    expect(h.stdout()).toContain("best fits the lead");
  });

  it("keeps answering the question when the lead points elsewhere", async () => {
    const h = harness();
    const store = memoryStore(tempDir(), {
      leads: [lead({ title: "Pricing Analyst", description: "Own the pricing model, reporting and revenue." })],
    });
    expect(await h.run(["answer", "--pipeline", WITH_BANK, "--question", "How have you saved money on carrier contracts?", "--lead", "ashby:kestrel"], { fileStore: () => store })).toBe(0);
    expect(h.stdout()).toContain("Story used: Supplier review");
  });

  it("explains a story bank with no ## headings instead of claiming nothing matched", async () => {
    const h = harness();
    const dir = tempDir();
    const { writeFileSync, readFileSync } = await import("node:fs");
    writeFileSync(`${dir}/flat.md`, "I saved £86k on carrier contracts.\n");
    writeFileSync(`${dir}/p.yml`, readFileSync(WITH_BANK, "utf8").replace("story-bank.md", "flat.md"));
    expect(await h.run(["answer", "--pipeline", `${dir}/p.yml`, "--question", "carrier contracts"])).toBe(2);
    expect(h.stderr()).toContain("has no stories");
    expect(h.stderr()).toContain("## heading");
  });

  it("fails when the lead is unknown", async () => {
    const h = harness();
    const store = memoryStore(tempDir(), { leads: [] });
    expect(await h.run(["answer", "--pipeline", WITH_BANK, "--question", "pricing", "--lead", "nope-nope"], { fileStore: () => store })).toBe(1);
    expect(h.stderr()).toContain("No lead matches");
  });

  it("fails honestly when no story relates to the question", async () => {
    const h = harness();
    expect(await h.run(["answer", "--pipeline", WITH_BANK, "--question", "Why astronomy?"])).toBe(1);
    expect(h.stderr()).toContain("nothing honest to draft");
    expect(h.stdout()).not.toContain("Draft:");
  });

  it("needs --question and a pipeline with a story_bank", async () => {
    const a = harness();
    expect(await a.run(["answer", "--pipeline", WITH_BANK])).toBe(2);
    expect(a.stderr()).toContain("--question");
    const b = harness();
    expect(await b.run(["answer", "--pipeline", FIXTURE_PIPELINE, "--question", "pricing"])).toBe(2);
    expect(b.stderr()).toContain("no story_bank");
  });

  it("reports a missing story bank file", async () => {
    const h = harness();
    const dir = tempDir();
    const { writeFileSync, readFileSync } = await import("node:fs");
    const file = `${dir}/p.yml`;
    writeFileSync(file, readFileSync(WITH_BANK, "utf8").replace("story-bank.md", "gone.md"));
    expect(await h.run(["answer", "--pipeline", file, "--question", "pricing"])).toBe(2);
    expect(h.stderr()).toContain("cannot read story bank gone.md");
  });

  it("says a view question is yours to write, not that nothing matched", async () => {
    const h = harness();
    expect(await h.run(["answer", "--pipeline", WITH_BANK, "--question", "How do you prioritise your week?"])).toBe(1);
    expect(h.stderr()).toContain("view, a habit or a plan");
    expect(h.stderr()).not.toContain("shares a word");
  });

  it("says a past-tense question about a hard moment is a hard moment, not a view", async () => {
    const h = harness();
    expect(await h.run(["answer", "--pipeline", WITH_BANK, "--question", "Tell us about a time you made a mistake."])).toBe(1);
    expect(h.stderr()).toContain("hard moment");
    expect(h.stderr()).not.toContain("view, a habit");
  });

  it("drafts from the story named with --story and refuses an unknown one", async () => {
    const h = harness();
    expect(await h.run(["answer", "--pipeline", WITH_BANK, "--question", "Tell us how you saved money", "--story", "Pricing model"])).toBe(0);
    expect(h.stdout()).toContain("Story used: Pricing model (chosen with --story)");
    const bad = harness();
    expect(await bad.run(["answer", "--pipeline", WITH_BANK, "--question", "x", "--story", "Nope"])).toBe(2);
    expect(bad.stderr()).toContain('Stories: "Reporting pack"');
    const empty = harness();
    expect(await empty.run(["answer", "--pipeline", WITH_BANK, "--question", "x", "--story", ""])).toBe(2);
    expect(empty.stderr()).toContain("--story needs a title");
  });

  it("lists other stories that matched", async () => {
    const h = harness();
    expect(await h.run(["answer", "--pipeline", WITH_BANK, "--question", "Tell us about pricing, reporting and carrier contracts"])).toBe(0);
    expect(h.stdout()).toContain("Other stories that matched:");
    expect(h.stdout()).toContain('add --story "<title>"');
  });

  it("warns when only the story's title matched", async () => {
    const h = harness();
    expect(await h.run(["answer", "--pipeline", WITH_BANK, "--question", "Tell us about a reporting pack"])).toBe(0);
    const titleOnly = harness();
    const dir = tempDir();
    const { writeFileSync, readFileSync } = await import("node:fs");
    writeFileSync(`${dir}/bank.md`, "## Market launch\n\nSigned 4 resellers in the Nordics.\n");
    writeFileSync(`${dir}/p.yml`, readFileSync(WITH_BANK, "utf8").replace("story-bank.md", "bank.md"));
    expect(await titleOnly.run(["answer", "--pipeline", `${dir}/p.yml`, "--question", "Tell us about launching in a new market."])).toBe(0);
    expect(titleOnly.stdout()).toContain("Only the story's title matched");
  });

  it("gives a practical question the practical-or-view message, and documents exit code 2", async () => {
    const h = harness();
    expect(await h.run(["answer", "--pipeline", WITH_BANK, "--question", "When can you start?"])).toBe(1);
    expect(h.stderr()).toContain("practical question");
    const help = harness();
    expect(await help.run(["answer", "--help"])).toBe(0);
    expect(help.stdout()).toContain("2 means a bad option");
  });

  it("refuses an over-long question and an over-large story bank", async () => {
    const long = harness();
    expect(await long.run(["answer", "--pipeline", WITH_BANK, "--question", "x".repeat(2_001)])).toBe(2);
    expect(long.stderr()).toContain("longer than");
    const big = harness();
    const dir = tempDir();
    const { writeFileSync, readFileSync } = await import("node:fs");
    writeFileSync(`${dir}/big.md`, `## Big\n\n${"I cut costs. ".repeat(20_000)}\n`);
    writeFileSync(`${dir}/p.yml`, readFileSync(WITH_BANK, "utf8").replace("story-bank.md", "big.md"));
    expect(await big.run(["answer", "--pipeline", `${dir}/p.yml`, "--question", "costs"])).toBe(2);
    expect(big.stderr()).toContain("larger than");
  });

  it("prints story titles on one line, with control characters removed", async () => {
    const h = harness();
    const dir = tempDir();
    const { writeFileSync, readFileSync } = await import("node:fs");
    writeFileSync(`${dir}/bank.md`, "## Costs\u0007 review\n\nI cut costs by 10%.\n\n## Costs\u0007 again\n\nI cut costs by 5%.\n");
    writeFileSync(`${dir}/p.yml`, readFileSync(WITH_BANK, "utf8").replace("story-bank.md", "bank.md"));
    expect(await h.run(["answer", "--pipeline", `${dir}/p.yml`, "--question", "How have you cut costs?"])).toBe(0);
    expect(h.stdout()).not.toContain("\u0007");
    expect(h.stdout()).toContain("Other stories that matched:");
  });

  it("says when the story matched on words the draft leaves out", async () => {
    const h = harness();
    const dir = tempDir();
    const { writeFileSync, readFileSync } = await import("node:fs");
    writeFileSync(`${dir}/bank.md`, "## Bid\n\nI wrote a funding bid for the trust that won £64,000 over three years for the youth service. Our trustees asked me to train two other staff in bid writing.\n");
    writeFileSync(`${dir}/p.yml`, `${readFileSync(WITH_BANK, "utf8").replace("story-bank.md", "bank.md")}drafts:\n  max_words: 15\n`);
    expect(await h.run(["answer", "--pipeline", `${dir}/p.yml`, "--question", "Describe a successful funding bid you wrote."])).toBe(0);
    expect(h.stdout()).toContain("The story also matched on");
  });

  it("answers a failure question from the story titled as one, and says so", async () => {
    const h = harness();
    const dir = tempDir();
    const { writeFileSync, readFileSync } = await import("node:fs");
    writeFileSync(`${dir}/bank.md`, "## Failed supplier switch\n\nI moved our packaging to a cheaper supplier. Deliveries slipped by a week. I moved half the orders back and set weekly checks.\n\n## Reporting pack\n\nI built a weekly report.\n");
    writeFileSync(`${dir}/p.yml`, readFileSync(WITH_BANK, "utf8").replace("story-bank.md", "bank.md"));
    expect(await h.run(["answer", "--pipeline", `${dir}/p.yml`, "--question", "Tell us about a time you made a mistake."])).toBe(0);
    expect(h.stdout()).toContain("Story used: Failed supplier switch");
    expect(h.stdout()).toContain("so this is the story you titled as one");
    const named = harness();
    expect(await named.run(["answer", "--pipeline", `${dir}/p.yml`, "--question", "Tell us about a mistake with a customer."])).toBe(1);
    expect(named.stderr()).toContain(`does not mention "customer".`);
    expect(named.stderr()).toContain(`"customer"`);
    const conflict = harness();
    expect(await conflict.run(["answer", "--pipeline", `${dir}/p.yml`, "--question", "Describe a time you disagreed with your manager."])).toBe(1);
  });

  it("says when the story chosen with --story shares no word with the question", async () => {
    const h = harness();
    expect(await h.run(["answer", "--pipeline", WITH_BANK, "--question", "Tell us about penguins.", "--story", "Pricing model"])).toBe(0);
    expect(h.stdout()).toContain("No sentence of this story shares a word with the question");
  });

  it("removes control characters from the draft", async () => {
    const h = harness();
    const dir = tempDir();
    const { writeFileSync, readFileSync } = await import("node:fs");
    writeFileSync(`${dir}/bank.md`, "## Costs\n\nI cut costs\u001b[31m by 10%.\n");
    writeFileSync(`${dir}/p.yml`, readFileSync(WITH_BANK, "utf8").replace("story-bank.md", "bank.md"));
    expect(await h.run(["answer", "--pipeline", `${dir}/p.yml`, "--question", "How have you cut costs?"])).toBe(0);
    expect(h.stdout()).not.toContain("\u001b");
  });

  it("warns about one matched word, not two, and about an extra argument", async () => {
    const dir = tempDir();
    const { writeFileSync, readFileSync } = await import("node:fs");
    writeFileSync(`${dir}/bank.md`, "## Stall\n\nI ran a market stall.\n\n## Shop\n\nI sold books.\n");
    writeFileSync(`${dir}/p.yml`, readFileSync(WITH_BANK, "utf8").replace("story-bank.md", "bank.md"));
    const one = harness();
    expect(await one.run(["answer", "--pipeline", `${dir}/p.yml`, "--question", "Have you managed a market stall?"])).toBe(0);
    expect(one.stdout()).not.toContain("Only one word");
    const extra = harness();
    expect(await extra.run(["answer", "stray", "--pipeline", `${dir}/p.yml`, "--question", "Have you managed a market stall?"])).toBe(0);
    expect(extra.stderr()).toContain('ignoring extra argument "stray"');
  });

  it("says a culture question names a topic no story mentions", async () => {
    const h = harness();
    expect(await h.run(["answer", "--pipeline", WITH_BANK, "--question", "Describe a time you improved team culture."])).toBe(1);
    expect(h.stderr()).toContain("asks about culture or values");
    expect(h.stderr()).not.toContain("hard moment");
  });

  it("shows what a failure story matched, and refuses when it does not mention everything the question names", async () => {
    const dir = tempDir();
    const { writeFileSync, readFileSync } = await import("node:fs");
    writeFileSync(`${dir}/bank.md`, "## Failed loan\n\nI missed the deadline for a form. The loan was delayed.\n\n## Stall\n\nI ran a stall.\n\n## Notes\n\n```\ncode only\n```\n");
    writeFileSync(`${dir}/p.yml`, readFileSync(WITH_BANK, "utf8").replace("story-bank.md", "bank.md"));
    const h = harness();
    expect(await h.run(["answer", "--pipeline", `${dir}/p.yml`, "--question", "Tell us about a time you missed a deadline on a loan."])).toBe(0);
    expect(h.stdout()).toContain("Matched on: missed, deadline, loan");
    expect(h.stdout()).not.toContain("Only one word");
    expect(h.stderr()).toContain('"Notes" has no text scout can draft from');
    const g = harness();
    expect(await g.run(["answer", "--pipeline", `${dir}/p.yml`, "--question", "Tell us about a time you missed a deadline on a grant."])).toBe(1);
    expect(g.stderr()).toContain('a failure involving "deadline", "grant"');
    expect(g.stderr()).toContain('("Failed loan") does not mention "grant".');
    const d = harness();
    expect(await d.run(["answer", "--pipeline", `${dir}/p.yml`, "--question", "Tell us about a time you disagreed with your director."])).toBe(1);
    expect(d.stderr()).toContain("scout never drafts those: only a failure, mistake or setback");
  });

  it("never warns about one matched word on a general question answered from the first story", async () => {
    const h = harness();
    expect(await h.run(["answer", "--pipeline", WITH_BANK, "--question", "What is your biggest achievement?"])).toBe(0);
    expect(h.stdout()).toContain("first story in your bank");
    expect(h.stdout()).not.toContain("Only one word");
  });

  it("names a story inside a comment, and a story whose comment never closes", async () => {
    const dir = tempDir();
    const { writeFileSync, readFileSync } = await import("node:fs");
    writeFileSync(`${dir}/bank.md`, "## Stall\n\nI ran a market stall. <!-- private\n\n## Shop\n\nI sold books.\n\n<!--\n## Old story\n\nGone.\n-->\n");
    writeFileSync(`${dir}/p.yml`, readFileSync(WITH_BANK, "utf8").replace("story-bank.md", "bank.md"));
    const h = harness();
    expect(await h.run(["answer", "--pipeline", `${dir}/p.yml`, "--question", "Tell us about selling books."])).toBe(0);
    expect(h.stderr()).toContain('"Old story" is inside a comment');
    expect(h.stderr()).toContain('a comment in "Stall" never closes');
    expect(h.stdout()).not.toContain("private");
  });

  it("is listed in the help", async () => {
    const h = harness();
    expect(await h.run(["answer", "--help"])).toBe(0);
    expect(h.stdout()).toContain("story_bank");
  });
});
