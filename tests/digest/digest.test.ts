import { shortId, watchHandle } from "../../src/util/id.ts";
import { describe, expect, it } from "vitest";
import { buildDigest, renderDigestMarkdown } from "../../src/digest/index.ts";
import { safeUrl } from "../../src/digest/render.ts";
import type { Digest, Lead } from "../../src/types.ts";
import { makeLead, makePipeline, makeScore, makeWarmLead } from "../fixtures/draft/make.ts";

const base = { runId: "run-1", date: "2026-12-09", followUps: [], pendingWatchlist: [], counts: { fetched: 40 } };

function lead(id: string, value: number, classification: "fit" | "stretch" | "near-miss", extra: Partial<Lead> = {}): Lead {
  return makeLead({
    id,
    title: `Role ${id}`,
    score: makeScore({ value, classification, summary: `${classification}: ${id}` }),
    ...extra,
  });
}

describe("buildDigest", () => {
  it("ranks by score, then newest posting, and caps each list at max_items", () => {
    const pipeline = makePipeline({ digest: { max_items: 3 } });
    const newLeads = [
      lead("a", 80, "fit", { postedAt: "2026-12-01T00:00:00Z" }),
      lead("b", 95, "fit", { postedAt: "2026-11-01T00:00:00Z" }),
      lead("c", 80, "fit", { postedAt: "2026-12-05T00:00:00Z" }),
      lead("d", 70, "fit"),
      lead("e", 71, "fit"),
      lead("f", 50, "stretch"),
    ];
    const d = buildDigest({ ...base, pipeline, newLeads, closedLeads: [] });
    expect(d.newFits.map((i) => i.leadId)).toEqual(["b", "c", "a"]);
    expect(d.newStretches.map((i) => i.leadId)).toEqual(["f"]);
    expect(d.counts).toMatchObject({ fetched: 40, newFits: 5, newStretches: 1 });
  });

  it("is independent of input order", () => {
    const pipeline = makePipeline();
    const leads = [lead("a", 80, "fit"), lead("b", 80, "fit"), lead("c", 90, "fit")];
    const one = buildDigest({ ...base, pipeline, newLeads: leads, closedLeads: [] });
    const two = buildDigest({ ...base, pipeline, newLeads: [...leads].reverse(), closedLeads: [] });
    expect(one.newFits).toEqual(two.newFits);
  });

  it("includes near misses only when the pipeline asks for them", () => {
    const newLeads = [lead("n", 40, "near-miss", { score: makeScore({ value: 40, classification: "near-miss", summary: 'near-miss: fails must "london" (location: Berlin)' }) })];
    const on = buildDigest({ ...base, pipeline: makePipeline(), newLeads, closedLeads: [] });
    const off = buildDigest({ ...base, pipeline: makePipeline({ digest: { include_near_misses: false } }), newLeads, closedLeads: [] });
    expect(on.nearMisses[0]?.summary).toContain("fails must");
    expect(off.nearMisses).toEqual([]);
  });

  it("puts leads with a signal under warmNoRole and never under fits", () => {
    const warm = makeWarmLead({ score: makeScore({ classification: "fit" }) });
    const d = buildDigest({ ...base, pipeline: makePipeline(), newLeads: [warm], closedLeads: [] });
    expect(d.newFits).toEqual([]);
    expect(d.warmNoRole[0]).toMatchObject({ leadId: "signal:larkspur-labs", summary: expect.any(String) });
  });

  it("falls back to the signal headline for an unscored warm lead", () => {
    const d = buildDigest({ ...base, pipeline: makePipeline(), newLeads: [makeWarmLead()], closedLeads: [] });
    expect(d.warmNoRole[0]).toMatchObject({ summary: "Larkspur Labs raises 4m seed round (2026-12-05)", score: 0 });
  });

  it("takes the latest non-follow-up draft", () => {
    const drafts = [
      { kind: "application-note" as const, text: "old", wordCount: 1, checks: [], createdAt: "2026-12-01T00:00:00Z" },
      { kind: "application-note" as const, text: "new", wordCount: 1, checks: [], createdAt: "2026-12-08T00:00:00Z" },
      { kind: "follow-up" as const, text: "nudge", wordCount: 1, checks: [], createdAt: "2026-12-09T00:00:00Z" },
    ];
    const d = buildDigest({ ...base, pipeline: makePipeline(), newLeads: [lead("a", 80, "fit", { drafts })], closedLeads: [] });
    expect(d.newFits[0]?.draft).toBe("new");
  });

  it("lists closed roles, follow-ups and pending companies and counts them", () => {
    const closedLeads = [makeLead({ id: "x", status: "closed", closedAt: "2026-12-08" })];
    const followUps = [{ leadId: "y", title: "T", company: "C", stage: "applied" as const, quietDays: 8, draft: "hi" }];
    const pendingWatchlist = [{ name: "Larkspur Labs", origin: "signal" as const, status: "pending-review" as const }];
    const d = buildDigest({ ...base, pipeline: makePipeline(), newLeads: [], closedLeads, followUps, pendingWatchlist });
    expect(d.closed).toEqual([{ leadId: "x", title: "Product Analyst", company: "Kestrel Health", closedAt: "2026-12-08" }]);
    expect(d.counts).toMatchObject({ closed: 1, followUps: 1, pendingWatchlist: 1 });
  });
});

describe("renderDigestMarkdown", () => {
  const full = (): Digest =>
    buildDigest({
      ...base,
      pipeline: makePipeline(),
      newLeads: [
        lead("ashby:kestrel-demo:1", 90, "fit", { drafts: [{ kind: "application-note", text: "Hi team,\n\nI would like the role.", wordCount: 7, checks: [], createdAt: "2026-12-09T00:00:00Z" }] }),
        lead("ashby:kestrel-demo:2", 60, "stretch"),
        lead("ashby:kestrel-demo:3", 40, "near-miss"),
        makeWarmLead(),
      ],
      closedLeads: [makeLead({ id: "z", title: "Old Role", closedAt: "2026-12-08" })],
      followUps: [{ leadId: "f", title: "Analyst", company: "Heron Works", stage: "applied", quietDays: 8, draft: "Just checking in." }],
      pendingWatchlist: [{ name: "Larkspur Labs", domain: "larkspur.example", origin: "signal", status: "pending-review", reason: "raised a seed round" }],
    });

  it("renders the title, one summary line and the sections in order", () => {
    const md = renderDigestMarkdown(full());
    const lines = md.split("\n");
    expect(lines[0]).toBe("# jobs-demo: 2026-12-09");
    expect(lines[2]).toBe("1 new fit, 1 stretch, 1 warm company, 1 follow-up due, 1 role closed, 1 near miss logged, 1 watchlist proposal");
    const headings = lines.filter((l) => l.startsWith("## "));
    expect(headings).toEqual([
      "## New fits",
      "## Stretches",
      "## Warm, no role yet",
      "## Follow-ups due",
      "## Near misses (logged, not for action)",
      "## Closed since last run",
      "## Watchlist proposals (approve or reject with the command under each)",
    ]);
  });

  it("renders an item with score, link, reason, quoted draft and commands", () => {
    const md = renderDigestMarkdown(full());
    expect(md).toContain("**Role ashby:kestrel-demo:1**, Kestrel Health");
    expect(md).toContain("Kestrel Health · 90/100 · [link](https://jobs.kestrelhealth.example/roles/4411)");
    expect(md).toContain("fit: ashby:kestrel-demo:1");
    expect(md).toContain("> Hi team,\n>\n> I would like the role.");
    const sid = shortId("ashby:kestrel-demo:1");
    expect(md).toContain(`\`scout approve ${sid}\` · \`scout reject ${sid}\``);
    const wid = watchHandle("Larkspur Labs");
    expect(md).toContain(`\`scout watchlist approve ${wid}\` · \`scout watchlist reject ${wid}\``);
  });

  it("gives near misses a reason but no draft or commands", () => {
    const md = renderDigestMarkdown(full());
    const section = md.split("## Near misses")[1]?.split("## Closed")[0] ?? "";
    expect(section).toContain("near-miss:");
    expect(section).not.toContain("scout approve");
  });

  it("escapes markdown and never links a non-http URL", () => {
    const hostile = lead("evil", 90, "fit", {
      title: "Analyst](javascript:alert(1)) <!-- hidden --> **bold**",
      company: "Acme_[x](http://evil.example) \u2014 Ltd",
      url: "javascript:alert(1)",
      score: makeScore({ summary: "# heading\n- list <script>x</script>" }),
    });
    const md = renderDigestMarkdown(buildDigest({ ...base, pipeline: makePipeline(), newLeads: [hostile], closedLeads: [] }));
    expect(md).not.toMatch(/(?<!\\)\]\(/);
    expect(md).not.toMatch(/(?<!\\)<(!--|script)/);
    expect(md).toContain("\\](javascript:alert(1))");
    expect(md).toContain("\\<!-- hidden --\\>");
    // The bracket before "(" is escaped, so "(javascript:" can never be a link target.
    expect(md).not.toMatch(/(?<!\\)\]\(javascript:/);
    expect(md).not.toMatch(/(?<!\\)\]\(http/);
    expect(md).not.toContain("\u2014");
    expect(md).not.toMatch(/^# heading/m);
    expect(md).not.toMatch(/^- list/m);
    expect(md).toContain("Acme\\_\\[x\\]");
  });

  it("neutralises link syntax inside a draft but keeps its wording", () => {
    const hostile = lead("evil", 90, "fit", {
      drafts: [{ kind: "outreach", text: "Re [x](javascript:alert(1)) <b>hi</b>", wordCount: 3, checks: [], createdAt: "2026-12-09T00:00:00Z" }],
    });
    const md = renderDigestMarkdown(buildDigest({ ...base, pipeline: makePipeline(), newLeads: [hostile], closedLeads: [] }));
    expect(md).toContain("> Re \\[x\\](javascript:alert(1)) \\<b\\>hi\\</b\\>");
  });

  it("encodes brackets in a good URL so it cannot end the link early", () => {
    const l = lead("a", 90, "fit", { url: "https://jobs.example/a(b)c d" });
    const md = renderDigestMarkdown(buildDigest({ ...base, pipeline: makePipeline(), newLeads: [l], closedLeads: [] }));
    expect(md).toContain("[link](https://jobs.example/a%28b%29c%20d)");
  });

  it("says so on an empty day and shows a friendly subset of the counts", () => {
    const counts = { fetched: 40, new: 3, merged: 2, duplicatesSkipped: 5, nearMiss: 1, reject: 4, warnings: 0 };
    const d = buildDigest({ ...base, counts, pipeline: makePipeline(), newLeads: [], closedLeads: [] });
    const md = renderDigestMarkdown(d);
    expect(md).toBe(
      "# jobs-demo: 2026-12-09\n\nNothing new today.\n\nCounts: 40 fetched, 3 new, 2 merged as duplicates, 5 already seen, 0 closed\n",
    );
    expect(md).not.toMatch(/nearMiss|newFits|followUps/);
  });

  it("does not call an empty day with source problems quiet", () => {
    const warnings = ["ashby kestrel-health-demo: HTTP 404", "funding-news: timed out"];
    const md = renderDigestMarkdown(buildDigest({ ...base, pipeline: makePipeline(), newLeads: [], closedLeads: [], warnings }));
    expect(md).toContain("Nothing new today, but 2 source problems.");
    expect(md).toContain("## Source problems\n\n- ashby kestrel-health-demo: HTTP 404\n- funding-news: timed out\n");
    expect(md).toContain("The full list is in the run output.");
    expect(md.indexOf("## Source problems")).toBeLessThan(md.indexOf("Counts:"));
  });

  it("puts source problems after the summary and before the leads on a normal day", () => {
    const newLeads = [lead("a", 90, "fit")];
    const md = renderDigestMarkdown(buildDigest({ ...base, pipeline: makePipeline(), newLeads, closedLeads: [], warnings: ["rss: bad XML"] }));
    expect(md).toContain("1 new fit, 1 source problem\n");
    const at = (t: string) => md.indexOf(t);
    expect(at("1 source problem")).toBeLessThan(at("## Source problems"));
    expect(at("## Source problems")).toBeLessThan(at("## New fits"));
  });

  it("shows at most ten source problems and counts the rest", () => {
    const warnings = Array.from({ length: 13 }, (_, i) => `source ${i}: failed`);
    const md = renderDigestMarkdown(buildDigest({ ...base, pipeline: makePipeline(), newLeads: [], closedLeads: [], warnings }));
    expect(md).toContain("- source 9: failed");
    expect(md).not.toContain("source 10: failed");
    expect(md).toContain("- and 3 more");
    expect(md).toContain("13 source problems");
  });

  it("escapes and flattens source problems", () => {
    const warnings = ["bad <script>alert(1)</script> [x](http://evil.example)\n# heading \u2014 more", "- fake list"];
    const md = renderDigestMarkdown(buildDigest({ ...base, pipeline: makePipeline(), newLeads: [], closedLeads: [], warnings }));
    expect(md).not.toContain("<script>");
    expect(md).not.toContain("[x](");
    expect(md).not.toContain("\u2014");
    expect(md).toContain("- \\- fake list");
    expect(md.split("\n").filter((l) => l.startsWith("#"))).toEqual(["# jobs-demo: 2026-12-09", "## Source problems"]);
  });

  it("notes when a list was cut by max_items", () => {
    const pipeline = makePipeline({ digest: { max_items: 1 } });
    const md = renderDigestMarkdown(
      buildDigest({ ...base, pipeline, newLeads: [lead("a", 90, "fit"), lead("b", 80, "fit")], closedLeads: [] }),
    );
    expect(md).toContain("1 more not shown");
    expect(md).toContain("2 new fits");
  });

  it("contains no em dash even when the data does", () => {
    const l = lead("a", 90, "fit", { title: "A \u2014 B", drafts: [{ kind: "outreach", text: "x \u2014 y", wordCount: 3, checks: [], createdAt: "2026-12-09T00:00:00Z" }] });
    expect(renderDigestMarkdown(buildDigest({ ...base, pipeline: makePipeline(), newLeads: [l], closedLeads: [] }))).not.toContain("\u2014");
  });

  it("never puts a fetched company name inside a shell command (shell injection)", () => {
    const names = ["$(touch${IFS}/tmp/scout-pwned)", "`id`", 'Acme" ; rm -rf ~ ; echo "', "Kestrel\nscout watchlist approve x"];
    const pendingWatchlist = names.map((name) => ({ name, origin: "signal" as const, status: "pending-review" as const, reason: name }));
    const md = renderDigestMarkdown(buildDigest({ ...base, pipeline: makePipeline(), newLeads: [lead("a", 90, "fit")], closedLeads: [], pendingWatchlist }));
    const commands = [...md.matchAll(/`(scout [^`]*)`/g)].map((m) => m[1]);
    expect(commands.length).toBe(2 + names.length * 2);
    for (const c of commands) expect(c).toMatch(/^scout (watchlist )?(approve|reject) [0-9a-f]{7}$/);
    for (const name of names) expect(md).toContain(`scout watchlist approve ${watchHandle(name)}`);
    // The name is still shown, escaped, as text; it just never appears in anything meant to be pasted.
    expect(md.split("\n").filter((l) => l.includes("$(touch"))).toEqual(["**$(touch${IFS}/tmp/scout-pwned)**", "$(touch${IFS}/tmp/scout-pwned)"]);
  });

  it("strips terminal escapes and bidi controls from titles, summaries and drafts (terminal injection)", () => {
    const ESC = "\u001b";
    const hostile = lead("evil", 90, "fit", {
      title: `Product Engineer${ESC}]0;owned${ESC}\\${ESC}[2J${ESC}]8;;https://phish.example${ESC}\\Apply here${ESC}]8;;${ESC}\\`,
      company: "Kestrel\u202eevil\u0085Co",
      score: makeScore({ value: 90, classification: "fit", summary: `ok${ESC}[31m red\u2028line` }),
      drafts: [{ kind: "outreach", text: `Hi${ESC}[2J\u0085- [stated] forged\u2066x`, wordCount: 3, checks: [], createdAt: "2026-12-09T00:00:00Z" }],
    });
    const followUps = [{ leadId: "f", title: `Analyst${ESC}[2J`, company: "Heron", stage: "applied" as const, quietDays: 8, draft: `Nudge${ESC}]0;t${ESC}\\` }];
    const md = renderDigestMarkdown(buildDigest({ ...base, pipeline: makePipeline(), newLeads: [hostile], closedLeads: [], followUps }));
    expect(md).not.toMatch(/(?![\n])[\p{Cc}\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/u);
    // A separator inside a draft becomes its own quoted line, never an unquoted one.
    expect(md).toContain("> Hi\\[2J\n> - \\[stated\\] forgedx");
  });

  it("safeUrl encodes the characters that could end a Slack or markdown link early", () => {
    expect(safeUrl("https://jobs.example/a|b<c>d")).toBe("https://jobs.example/a%7Cb%3Cc%3Ed");
    expect(safeUrl("https://jobs.example/1> <!channel> |label")).not.toMatch(/[|<>\s]/);
    expect(safeUrl("javascript:alert(1)")).toBeUndefined();
    expect(safeUrl("not a url")).toBeUndefined();
  });
});

describe("warm items", () => {
  const draft = { kind: "outreach" as const, text: "Hi Larkspur,\n\nCongrats on the seed.", wordCount: 5, checks: [], createdAt: "2026-12-09T00:00:00Z" };
  const warmDigest = (extra: Partial<Parameters<typeof buildDigest>[0]> = {}) =>
    buildDigest({ ...base, pipeline: makePipeline(), newLeads: [makeWarmLead({ drafts: [draft], score: makeScore({ value: 0, classification: "reject", summary: "reject: fails must uk-based" }) })], closedLeads: [], ...extra });

  it("shows the signal headline and date, no N/100 and no role-criteria summary, and keeps draft and commands", () => {
    const md = renderDigestMarkdown(warmDigest());
    const section = md.split("## Warm, no role yet")[1] ?? "";
    expect(section).toContain("**Larkspur Labs**, Larkspur Labs · [link](https://news.example/larkspur)");
    expect(section).toContain("Larkspur Labs raises 4m seed round (2026-12-05)");
    expect(section).not.toMatch(/\/100/);
    expect(section).not.toContain("reject: fails must");
    expect(section).toContain("> Hi Larkspur,");
    const sid = shortId("signal:larkspur-labs");
    expect(section).toContain(`\`scout approve ${sid}\` · \`scout reject ${sid}\``);
  });

  it("still scores ordinary role items", () => {
    expect(renderDigestMarkdown(full2())).toContain("· 90/100 ·");
  });
});

function full2(): Digest {
  return buildDigest({ ...base, pipeline: makePipeline(), newLeads: [lead("a", 90, "fit")], closedLeads: [] });
}

describe("style notes", () => {
  const withDraft = (id: string, value: number, c: "fit" | "stretch") =>
    lead(id, value, c, { drafts: [{ kind: "application-note", text: "Hello.", wordCount: 1, checks: [], createdAt: "2026-12-09T00:00:00Z" }] });
  const notes = ["Name one thing about the company.", "Keep it under 80 words."];
  const pipeline = () => makePipeline({ drafts: { style_notes: notes } });

  it("passes the pipeline's notes through the digest", () => {
    const d = buildDigest({ ...base, pipeline: pipeline(), newLeads: [], closedLeads: [] });
    expect(d.styleNotes).toEqual(notes);
  });

  it("leaves styleNotes off when there are none", () => {
    expect(buildDigest({ ...base, pipeline: makePipeline(), newLeads: [], closedLeads: [] }).styleNotes).toBeUndefined();
  });

  it("renders one 'Before you send' line above the first draft section only", () => {
    const d = buildDigest({ ...base, pipeline: pipeline(), newLeads: [withDraft("a", 90, "fit"), withDraft("b", 50, "stretch")], closedLeads: [] });
    const md = renderDigestMarkdown(d);
    expect(md.match(/Before you send/g)).toHaveLength(1);
    expect(md).toContain("Before you send: Name one thing about the company. Keep it under 80 words.\n\n## New fits");
  });

  it("skips sections without drafts and escapes the notes", () => {
    const p = makePipeline({ drafts: { style_notes: ["Avoid [links](http://x.example) and <b>html</b>"] } });
    const d = buildDigest({ ...base, pipeline: p, newLeads: [lead("a", 90, "fit"), withDraft("b", 50, "stretch")], closedLeads: [] });
    const md = renderDigestMarkdown(d);
    expect(md.indexOf("## New fits")).toBeLessThan(md.indexOf("Before you send"));
    expect(md.indexOf("Before you send")).toBeLessThan(md.indexOf("## Stretches"));
    expect(md).toContain("Before you send: Avoid \\[links\\](http://x.example) and \\<b\\>html\\</b\\>.");
  });

  it("prints nothing when no section has a draft", () => {
    const d = buildDigest({ ...base, pipeline: pipeline(), newLeads: [lead("a", 90, "fit")], closedLeads: [] });
    expect(renderDigestMarkdown(d)).not.toContain("Before you send");
  });
});
