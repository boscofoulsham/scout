import { describe, expect, it } from "vitest";
import { draftFor, followUpDraft } from "../../src/draft/index.ts";
import { makeLead, makePipeline, makeSignal, makeWarmLead } from "../fixtures/draft/make.ts";

const now = new Date("2026-12-09T07:00:00Z");

describe("draftFor application-note", () => {
  it("writes a short note that names the role and one reason, and passes every check", () => {
    const d = draftFor(makeLead(), makePipeline(), "application-note", now);
    expect(d.kind).toBe("application-note");
    expect(d.createdAt).toBe("2026-12-09T07:00:00.000Z");
    expect(d.text).toBe(
      "Hi Kestrel Health team, I'd like to be considered for the Product Analyst role. What caught my eye: Health tech product, Remote friendly. Data analyst with three years in health tech and a bias for plain dashboards.\nThanks, Sam",
    );
    expect(d.checks.every((c) => c.passed)).toBe(true);
    expect(d.wordCount).toBe(d.text.split(/\s+/).length);
  });

  it("falls back to the rule's own reason when the config gives no description", () => {
    const pipeline = makePipeline({
      criteria: { prefer: [{ id: "health", weight: 30, when: { field: "text", any: ["health"] } }] },
    });
    const d = draftFor(makeLead(), pipeline, "application-note", now);
    expect(d.text).toContain('What caught my eye: text mentions "health"');
  });

  it("omits the reason when nothing matched, instead of inventing one", () => {
    const lead = makeLead({ score: undefined });
    const d = draftFor(lead, makePipeline(), "application-note", now);
    expect(d.text).not.toContain("caught my eye");
  });

  it("drops the profile line, then the reason, to stay inside max_words", () => {
    const pipeline = makePipeline({ drafts: { max_words: 22 } });
    const d = draftFor(makeLead(), pipeline, "application-note", now);
    expect(d.wordCount).toBeLessThanOrEqual(22);
    expect(d.text).toContain("considered for the Product Analyst role");
    expect(d.text).not.toContain("Data analyst");
    expect(d.checks.find((c) => c.id === "word-limit")?.passed).toBe(true);
  });

  it("cuts a template on a sentence boundary when it runs long", () => {
    const pipeline = makePipeline({
      drafts: { max_words: 12, template: "Hi {name}. I like {company} a lot. Here is a second long sentence that goes on and on and on." },
    });
    const d = draftFor(makeLead(), pipeline, "application-note", now);
    expect(d.text).toBe("Hi Kestrel Health team. I like Kestrel Health a lot.");
  });

  it("neutralises placeholders and dashes that arrive inside fetched titles", () => {
    const lead = makeLead({ title: "Analyst [Remote] {EU} \u2014 Health" });
    const d = draftFor(lead, makePipeline(), "application-note", now);
    expect(d.text).toContain("Analyst (Remote) EU, Health role");
    expect(d.checks.find((c) => c.id === "no-placeholders")?.passed).toBe(true);
    expect(d.checks.find((c) => c.id === "no-em-dash")?.passed).toBe(true);
  });

  it("flags a banned word that came from the lead rather than hiding it", () => {
    const d = draftFor(makeLead({ title: "Data Ninja" }), makePipeline(), "application-note", now);
    expect(d.checks.find((c) => c.id === "banned-words")?.detail).toBe("found: ninja");
  });
});

describe("draftFor outreach", () => {
  it("congratulates on a recent stated round and asks to send a CV", () => {
    const d = draftFor(makeWarmLead(), makePipeline(), "outreach", now);
    expect(d.text).toBe(
      "Hi Larkspur Labs team, congrats on the £4m seed round! Data analyst with three years in health tech and a bias for plain dashboards. Can I send you my CV?\nThanks, Sam",
    );
    expect(d.checks.every((c) => c.passed)).toBe(true);
  });

  it("skips the congratulation when the raise is not recent", () => {
    const lead = makeWarmLead({ signal: makeSignal({ at: "2026-09-01T00:00:00Z" }) });
    const d = draftFor(lead, makePipeline(), "outreach", now);
    expect(d.text.startsWith("Hi Larkspur Labs team, Data analyst")).toBe(true);
    expect(d.text).not.toContain("congrats");
  });

  it("does not make up a round when the signal gives none", () => {
    const lead = makeWarmLead({ signal: makeSignal({ details: undefined }) });
    const d = draftFor(lead, makePipeline(), "outreach", now);
    expect(d.text).not.toMatch(/seed|£|raise/);
  });

  it("addresses a named contact only when the signal supplies one", () => {
    const lead = makeWarmLead({ signal: makeSignal({ details: { round: "seed", contact: "Alex Example" } }) });
    expect(draftFor(lead, makePipeline(), "outreach", now).text.startsWith("Hi Alex, congrats on the seed round!")).toBe(true);
  });

  it.each([
    ["company", "Would a short call make sense?"],
    ["investor", "Would you be open to a short intro call?"],
    ["partner", "Would a short call to see if there is a fit make sense?"],
  ])("a %s pipeline ends with one clear ask", (kind, ask) => {
    const pipeline = makePipeline({ kind, name: "other-demo" });
    const d = draftFor(makeWarmLead(), pipeline, "outreach", now);
    expect(d.text).toContain(`I saw the news: Larkspur Labs raises 4m seed round. `);
    expect(d.text).toContain(ask);
    expect(d.text).not.toContain("CV");
    expect(d.checks.every((c) => c.passed)).toBe(true);
  });
});

describe("pipeline.drafts.template", () => {
  const template = "Hi {name}, re {title} at {company}. {reason} {profile} Round: {round}.\n{sign_off}";

  it("fills every placeholder", () => {
    const d = draftFor(makeLead(), makePipeline({ drafts: { template } }), "application-note", now);
    expect(d.text).toBe(
      [
        "Hi Kestrel Health team, re Product Analyst at Kestrel Health. What caught my eye: Health tech product, Remote friendly. Data analyst with three years in health tech and a bias for plain dashboards. Round:.",
        "Thanks, Sam",
      ].join("\n"),
    );
  });

  it("does not expand placeholders found inside lead data", () => {
    const lead = makeLead({ title: "{company} lead" });
    const d = draftFor(lead, makePipeline({ drafts: { template: "Re {title} at {company}." } }), "application-note", now);
    expect(d.text).toBe("Re company lead at Kestrel Health.");
  });

  it("leaves an unknown placeholder visible so the placeholder check fails", () => {
    const d = draftFor(makeLead(), makePipeline({ drafts: { template: "Hi {nmae}." } }), "application-note", now);
    expect(d.checks.find((c) => c.id === "no-placeholders")?.passed).toBe(false);
  });

  it("fills {round} for a recent raise", () => {
    const d = draftFor(makeWarmLead(), makePipeline({ drafts: { template: "Congrats on the {round}!" } }), "outreach", now);
    expect(d.text).toBe("Congrats on the £4m seed round!");
  });
});

describe("no invented facts", () => {
  it("only uses words found in the lead, the profile, the score or the fixed phrasing", () => {
    const pipeline = makePipeline();
    const lead = makeLead({ title: "Quokka Wrangler", company: "Zorblax Industries" });
    const source = [
      lead.title,
      lead.company,
      pipeline.profile.summary,
      pipeline.profile.sign_off,
      ...pipeline.criteria.prefer.map((r) => r.description ?? ""),
    ]
      .join(" ")
      .toLowerCase();
    const fixed = new Set("hi team i'd like to be considered for the role what caught my eye".split(" "));
    const words = draftFor(lead, pipeline, "application-note", now)
      .text.toLowerCase()
      .replace(/[^a-z' \n]/g, " ")
      .split(/\s+/)
      .filter(Boolean);
    const unknown = words.filter((w) => !fixed.has(w) && !source.includes(w));
    expect(unknown).toEqual([]);
  });
});

describe("followUpDraft", () => {
  const applied = makeLead({
    stage: "applied",
    stageHistory: [
      { stage: "found", at: "2026-12-01T06:00:00Z" },
      { stage: "applied", at: "2026-12-02T10:00:00Z" },
    ],
  });

  it("nudge 1 is a polite check-in naming the role, company and date applied", () => {
    const d = followUpDraft(applied, 7, 1, makePipeline(), now);
    expect(d.kind).toBe("follow-up");
    expect(d.text).toBe(
      "Hi Kestrel Health team, just checking in on my application for the Product Analyst role at Kestrel Health (I applied on 2 December). Happy to share anything else that would help.\nThanks, Sam",
    );
    expect(d.checks.every((c) => c.passed)).toBe(true);
  });

  it("nudge 1 falls back to the quiet days when no applied event exists", () => {
    const d = followUpDraft(makeLead(), 9, 1, makePipeline(), now);
    expect(d.text).toContain("(I have not heard back in 9 days)");
  });

  it("nudge 2 is shorter and offers to close the loop", () => {
    const first = followUpDraft(applied, 14, 1, makePipeline(), now);
    const second = followUpDraft(applied, 14, 2, makePipeline(), now);
    expect(second.wordCount).toBeLessThan(first.wordCount);
    expect(second.text).toContain("close the loop");
    expect(second.text).toContain("the Product Analyst role at Kestrel Health");
    expect(second.checks.every((c) => c.passed)).toBe(true);
  });

  it("refers to a note, not an application, outside job pipelines", () => {
    const d = followUpDraft(makeWarmLead(), 6, 1, makePipeline({ kind: "investor", name: "raise-demo" }), now);
    expect(d.text).toContain("my earlier note to Larkspur Labs");
    expect(d.text).not.toContain("application");
  });

  it("is reachable through draftFor with kind follow-up", () => {
    expect(draftFor(applied, makePipeline(), "follow-up", now).kind).toBe("follow-up");
  });
});
