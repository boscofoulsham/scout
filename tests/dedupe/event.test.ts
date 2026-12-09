import { describe, expect, it } from "vitest";
import { eventFingerprint, firstSentence, fundingRounds, moneyAmounts, sameEvent } from "../../src/dedupe/index.ts";

interface Item {
  title: string;
  description: string;
  company?: string;
  companyDomain?: string;
  location?: string;
}

const fp = (i: Item) =>
  eventFingerprint({ company: "Larchmont Ventures", location: "London, UK", ...i });

const same = (a: Item, b: Item): boolean => sameEvent(fp(a), fp(b));

describe("moneyAmounts", () => {
  it("reads symbol, word and code forms as one amount", () => {
    for (const text of ["a £2m seed", "a £2 million seed", "2,000,000 GBP", "GBP 2m", "(£2M)", "£2,000,000"]) {
      expect([...moneyAmounts(text)]).toEqual(["gbp:2000000"]);
    }
  });

  it("keeps currencies and decimals apart", () => {
    expect([...moneyAmounts("$5m and €5m")]).toEqual(["usd:5000000", "eur:5000000"]);
    expect([...moneyAmounts("a £1.2m pre-seed")]).toEqual(["gbp:1200000"]);
    expect([...moneyAmounts("cheques of $750k to $2bn")]).toEqual(["usd:750000", "usd:2000000000"]);
  });

  it("ignores numbers without a currency and units that run into a word", () => {
    expect(moneyAmounts("200,000 users and 30 sites").size).toBe(0);
    expect([...moneyAmounts("£500 bonus")]).toEqual(["gbp:500"]);
  });
});

describe("fundingRounds", () => {
  it("names rounds and keeps pre-seed apart from seed", () => {
    expect([...fundingRounds("Leads £2m Seed Round")]).toEqual(["seed"]);
    expect([...fundingRounds("a pre-seed round")]).toEqual(["pre-seed"]);
    expect([...fundingRounds("a preseed round")]).toEqual(["pre-seed"]);
    expect([...fundingRounds("its Series B")]).toEqual(["series-b"]);
  });

  it("does not read a series of things as a round", () => {
    expect(fundingRounds("a series about sleep").size).toBe(0);
  });
});

describe("firstSentence", () => {
  it("stops at the first full stop followed by a new sentence", () => {
    expect(firstSentence("Larchmont led a £1.2m round in Quillby. It has 40 staff.")).toBe("Larchmont led a £1.2m round in Quillby.");
  });

  it("returns the whole text when there is one sentence", () => {
    expect(firstSentence("  No full stop here  ")).toBe("No full stop here");
  });
});

describe("eventFingerprint", () => {
  it("reads amounts, rounds and names of other parties, not the organisation's own name", () => {
    const f = fp({
      title: "Larchmont Ventures leads £2m seed in Quillby Sleep",
      description: "Larchmont Ventures has led a £2m seed round in Quillby Sleep, a Leeds app that helps people sleep.",
    });
    expect([...f.amounts]).toEqual(["gbp:2000000"]);
    expect([...f.rounds]).toEqual(["seed"]);
    expect([...f.entities]).toEqual(["quillby", "leeds"]);
    expect(f.tokens.has("event:funding")).toBe(true);
    expect([...f.tokens].some((t) => t.includes("larchmont") || t.includes("london"))).toBe(false);
  });

  it("folds possessives in names", () => {
    expect(fp({ title: "Our co-lead in Quillby's £2m seed", description: "We co-led the round in Quillby." }).entities).toEqual(new Set(["quillby"]));
  });

  it("does not take title-case words, sentence starts, titles or broad places for names", () => {
    const f = fp({
      title: "Why Larchmont Leads The Quillby Seed Round In The UK",
      description: "Partner Sam Sample said the seed round in Quillby leads the way in the UK. Two angels joined.",
    });
    expect([...f.entities].sort()).toEqual(["quillby", "sam"]);
  });

  it("reads a name of several words once, by its first word", () => {
    const f = fp({ title: "Larchmont backs Calder Fertility Labs", description: "Calder Fertility Labs builds fertility tests." });
    expect([...f.entities]).toEqual(["calder"]);
  });

  it("does not take the words of a title-case headline for names unless the description does", () => {
    const f = fp({ title: "Quillby Raises Seed Round Led By Larchmont", description: "The round in Quillby was led by Larchmont Ventures." });
    expect([...f.headlineNames]).toEqual(["quillby"]);
  });

  it("treats words that look like object properties as plain words", () => {
    const f = fp({ title: "Larchmont backs Constructor and Prototype", description: "constructor toString" });
    expect([...f.tokens].every((t) => typeof t === "string")).toBe(true);
    expect(f.tokens.has("w:constructor")).toBe(true);
  });

  it("does not read a currency code as a name", () => {
    expect(fp({ title: "Larchmont leads Quillby seed (2,000,000 GBP)", description: "" }).entities).toEqual(new Set(["quillby"]));
  });

  it("only reads amounts and rounds in funding news, where they describe the event", () => {
    const f = fp({
      company: "Fellwalk Gyms",
      location: "Leeds, UK",
      title: "Fellwalk Gyms partners with Brackenby Foods",
      description: "Fellwalk Gyms, a series A company that raised £5m last year, has partnered with Brackenby Foods.",
    });
    expect(f.amounts.size).toBe(0);
    expect(f.rounds.size).toBe(0);
    expect(f.tokens.has("event:partner")).toBe(true);
  });

  it("folds ways of saying partners with to one event token", () => {
    for (const title of ["Fellwalk teams up with a payroll provider", "Fellwalk joins forces with a payroll provider", "Fellwalk announces payroll partnership"]) {
      const f = fp({ company: "Fellwalk", title, description: "" });
      expect([...f.tokens].sort()).toEqual(["event:partner", "w:payroll"]);
    }
  });

  it("leaves numbers out of the content words", () => {
    const f = fp({ company: "Fellwalk Gyms", title: "Fellwalk Gyms opens its 26th site with 300 staff", description: "" });
    expect([...f.tokens].sort()).toEqual(["event:open", "w:site", "w:staff"]);
  });

  it("caps the text it reads", () => {
    const f = fp({ title: "Larchmont leads seed in Quillby", description: `${"word ".repeat(100_000)}.` });
    expect(f.entities).toEqual(new Set(["quillby"]));
  });
});

describe("sameEvent", () => {
  const fundingNews: Item = {
    title: "Larchmont Ventures leads £2m seed in Quillby Sleep",
    description: "Larchmont Ventures has led a £2m seed round in Quillby Sleep, a Leeds app for shift workers.",
  };

  it("matches one round reported under different headlines", () => {
    expect(same(fundingNews, { title: "Why we backed Quillby: our £2 million seed lead", description: "This week we led the seed round for Quillby." })).toBe(true);
    expect(same(fundingNews, { title: "Quillby Raises Seed Round Led By Larchmont", description: "Quillby has raised a 2,000,000 GBP seed round." })).toBe(true);
  });

  it("does not match a different amount, a different round or a different start-up", () => {
    expect(same(fundingNews, { title: "Larchmont Ventures leads £1.2m seed in Quillby Sleep", description: "" })).toBe(false);
    expect(same(fundingNews, { title: "Larchmont Ventures leads £2m pre-seed in Quillby Sleep", description: "" })).toBe(false);
    expect(same(fundingNews, { title: "Larchmont Ventures leads £2m seed in Ottermere", description: "Larchmont Ventures has led a £2m seed round in Ottermere, a Leeds app for shift workers." })).toBe(false);
  });

  it("does not match a fund close with a deal by the same investor", () => {
    expect(same(fundingNews, { title: "Larchmont Ventures closes £60m second fund", description: "Larchmont Ventures has closed a £60m fund for UK health start-ups." })).toBe(false);
  });

  const partner = (title: string, description = ""): Item => ({ company: "Fellwalk Gyms", location: "Leeds, UK", title, description });

  it("matches a partnership with no named partner when the wording agrees enough", () => {
    expect(
      same(
        partner("Fellwalk Gyms partners with a smoothie brand across its sites", "Fellwalk Gyms has partnered with a smoothie brand to serve protein drinks."),
        partner("Fellwalk Gyms teams up with smoothie brand for member perks", "Fellwalk Gyms teams up with a smoothie brand to serve protein drinks to members."),
      ),
    ).toBe(true);
  });

  it("does not match partnerships with different named partners", () => {
    expect(same(partner("Fellwalk Gyms partners with Brackenby Foods on snacks"), partner("Fellwalk Gyms partners with Tarnside Drinks on snacks"))).toBe(false);
  });

  it("does not match partnerships whose only common ground is the kind of event and a generic noun", () => {
    expect(
      same(
        partner("Fellwalk Gyms partners with a coffee brand", "Fellwalk Gyms has partnered with a coffee brand to serve cold brew."),
        partner("Fellwalk Gyms partners with a payroll provider", "Fellwalk Gyms has partnered with a payroll provider on staff perks."),
      ),
    ).toBe(false);
  });

  it("does not match an office opening with a partnership, or offices in different cities", () => {
    expect(same(partner("Fellwalk Gyms opens Dublin office"), partner("Fellwalk Gyms partners with Brackenby Foods"))).toBe(false);
    expect(same(partner("Fellwalk Gyms opens Berlin office"), partner("Fellwalk Gyms opens Paris office"))).toBe(false);
  });

  it("needs at least two shared tokens", () => {
    expect(same(partner("Fellwalk Gyms partners with Brackenby"), partner("Brackenby"))).toBe(false);
  });
});
