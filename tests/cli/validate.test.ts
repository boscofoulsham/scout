import { describe, expect, it } from "vitest";
import { summarisePipeline } from "../../src/commands/validate.ts";
import { loadPipeline } from "../../src/config/load.ts";
import { FIXTURE_PIPELINE, INVALID_PIPELINE, MODEL_PIPELINE, harness } from "./helpers.ts";

const real = { loadPipeline };

describe("scout validate", () => {
  it("accepts a valid file and summarises it in a paragraph", async () => {
    const h = harness();
    expect(await h.run(["validate", FIXTURE_PIPELINE], real)).toBe(0);
    const text = h.stdout();
    expect(text).toContain("is valid.");
    expect(text).toContain("jobs tracks role leads from 2 sources (1 ashby, 1 funding-rss)");
    expect(text).toContain("watchlist of 1 company");
    expect(text).toContain("1 must-have (1 hard), 1 exclusion, 1 preference");
    expect(text).toContain("fit from 70, stretch from 45, near-miss from 30");
    expect(text).toContain("model scoring off");
    expect(text).toContain("notifications go to stdout");
    expect(text.trim().split("\n")).toHaveLength(2);
  });

  it("says when model scoring is on", () => {
    expect(summarisePipeline(loadPipeline(MODEL_PIPELINE).pipeline)).toContain("model scoring on (claude-haiku-5-5, up to 15 points)");
  });

  it("exits 2 and names the problem for an invalid file", async () => {
    const h = harness();
    expect(await h.run(["validate", INVALID_PIPELINE], real)).toBe(2);
    expect(h.stderr()).toContain("is not a valid scout pipeline");
    expect(h.stdout()).toBe("");
  });

  it("exits 2 for a missing file or no file", async () => {
    const h = harness();
    expect(await h.run(["validate", "nope.yml"], real)).toBe(2);
    expect(await h.run(["validate"], real)).toBe(2);
  });
});
