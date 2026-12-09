import { describe, expect, it } from "vitest";
import type { Condition } from "../../src/config/schema.ts";
import type { Lead, Signal, WatchCompany } from "../../src/types.ts";
import { proposeFromSignals } from "../../src/watchlist/index.ts";
import type { Matcher } from "../../src/watchlist/index.ts";
import { NOW } from "./helpers.ts";

function signal(over: Partial<Signal> = {}): Signal {
  return {
    id: "s1",
    kind: "funding",
    company: "Heron Labs",
    headline: "Heron Labs raised £4m seed led by Example Ventures",
    url: "https://news.example/heron",
    sourceId: "funding-rss",
    at: "2026-12-08T10:00:00.000Z",
    ...over,
  };
}

const MATCH: Condition = { field: "text", any: ["seed"] };
/** Stand-in for evalCondition: matches when the condition's first phrase is in the lead text. */
const fakeMatcher: Matcher = (cond, lead) => {
  const phrase = "any" in cond && cond.any ? cond.any[0]! : "";
  const matched = `${lead.title} ${lead.description}`.toLowerCase().includes(phrase.toLowerCase());
  return { matched, reason: matched ? phrase : "no" };
};

describe("proposeFromSignals", () => {
  it("proposes a funding company as pending-review with a reason and date", () => {
    const out = proposeFromSignals([signal({ companyDomain: "heronlabs.example" })], [], undefined, NOW);
    expect(out).toEqual([
      {
        name: "Heron Labs",
        domain: "heronlabs.example",
        origin: "signal",
        status: "pending-review",
        reason: "Heron Labs raised £4m seed led by Example Ventures (2026-12-08, funding-rss)",
        discoveredAt: NOW.toISOString(),
      },
    ]);
  });

  it("omits domain when the signal has none and ignores non-funding signals", () => {
    const out = proposeFromSignals([signal(), signal({ id: "s2", kind: "hiring", company: "Osprey" }), signal({ id: "s3", kind: "launch", company: "Wren" })], [], undefined, NOW);
    expect(out).toHaveLength(1);
    expect(out[0]).not.toHaveProperty("domain");
  });

  it("skips companies already watched, by folded name or by domain, in any status", () => {
    const watched: WatchCompany[] = [
      { name: "HERON LABS Ltd.", origin: "config", status: "active" },
      { name: "Osprey Co", domain: "osprey.example", origin: "signal", status: "rejected" },
    ];
    const signals = [
      signal(),
      signal({ id: "s2", company: "Osprey Systems", companyDomain: "www.osprey.example" }),
      signal({ id: "s3", company: "Wren Bio" }),
    ];
    expect(proposeFromSignals(signals, watched, undefined, NOW).map((c) => c.name)).toEqual(["Wren Bio"]);
  });

  it("dedupes within the batch by name and by domain", () => {
    const signals = [
      signal({ id: "a", company: "Heron Labs" }),
      signal({ id: "b", company: "heron labs", headline: "Heron Labs closes round" }),
      signal({ id: "c", company: "Heron", companyDomain: "heronlabs.example" }),
      signal({ id: "d", company: "Heron Labs Inc", companyDomain: "heronlabs.example" }),
      signal({ id: "e", company: "Wren Bio", companyDomain: "wren.example" }),
      signal({ id: "f", company: "Wren Biosciences", companyDomain: "wren.example" }),
    ];
    expect(proposeFromSignals(signals, [], undefined, NOW).map((c) => c.name)).toEqual(["Heron Labs", "Heron", "Wren Bio"]);
  });

  it("only counts signals that match the condition, judged on a pseudo-lead built from the signal", () => {
    const seen: Lead[] = [];
    const spy: Matcher = (c, l) => {
      seen.push(l);
      return fakeMatcher(c, l);
    };
    const signals = [signal(), signal({ id: "s2", company: "Wren Bio", headline: "Wren Bio raised £10m Series A" })];
    const out = proposeFromSignals(signals, [], MATCH, NOW, spy);
    expect(out.map((c) => c.name)).toEqual(["Heron Labs"]);
    expect(seen[0]).toMatchObject({
      title: signals[0]!.headline,
      description: signals[0]!.headline,
      company: "Heron Labs",
      kind: "company",
      url: "https://news.example/heron",
    });
  });

  it("does not call the matcher for watched or non-funding signals, nor when no match is configured", () => {
    let calls = 0;
    const counting: Matcher = () => {
      calls += 1;
      return { matched: true, reason: "" };
    };
    proposeFromSignals([signal({ kind: "hiring" })], [], MATCH, NOW, counting);
    proposeFromSignals([signal()], [{ name: "Heron Labs", origin: "config", status: "active" }], MATCH, NOW, counting);
    proposeFromSignals([signal()], [], undefined, NOW, counting);
    expect(calls).toBe(0);
  });

  it("a company rejected by the matcher can still be proposed by a later matching signal", () => {
    const signals = [
      signal({ id: "a", headline: "Heron Labs hires a CFO" }),
      signal({ id: "b", headline: "Heron Labs raised a seed round" }),
    ];
    expect(proposeFromSignals(signals, [], MATCH, NOW, fakeMatcher)).toHaveLength(1);
  });

  it("ignores a blank company name and a junk domain", () => {
    const out = proposeFromSignals([signal({ company: "  " }), signal({ id: "x", company: "Wren Bio", companyDomain: "not a domain/" })], [], undefined, NOW);
    expect(out).toHaveLength(1);
    expect(out[0]).not.toHaveProperty("domain");
  });
});
