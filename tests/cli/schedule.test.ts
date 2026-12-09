import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { workflowTemplate } from "../../src/commands/init.ts";

const dir = new URL("../../examples/schedule/", import.meta.url).pathname;
const read = (name: string) => readFileSync(join(dir, name), "utf8");

interface Workflow {
  on: { schedule: { cron: string }[]; workflow_dispatch: unknown };
  concurrency: { group: string; "cancel-in-progress": boolean };
  permissions: Record<string, string>;
  jobs: Record<string, { steps: { name?: string; uses?: string; run?: string; with?: Record<string, string>; env?: Record<string, string> }[] }>;
}

describe("examples/schedule/github-actions.yml", () => {
  const workflow = parse(read("github-actions.yml")) as Workflow;

  it("runs twice a day on weekdays", () => {
    expect(workflow.on.schedule).toHaveLength(2);
    for (const { cron } of workflow.on.schedule) expect(cron).toMatch(/^\d+ \d+ \* \* 1-5$/);
    expect("workflow_dispatch" in workflow.on).toBe(true);
  });

  it("never lets two runs overlap", () => {
    expect(workflow.concurrency.group).toBeTruthy();
    expect(workflow.concurrency["cancel-in-progress"]).toBe(false);
  });

  it("asks for contents: write and nothing else", () => {
    expect(workflow.permissions).toEqual({ contents: "write" });
  });

  it("runs scout from GitHub on the jobs pipeline with a state folder", () => {
    const steps = workflow.jobs.scout?.steps ?? [];
    const run = steps.find((s) => s.name === "Run scout");
    expect(run).toMatchObject({ uses: "boscofoulsham/scout@v1.0.0", with: { pipelines: "pipelines/jobs.yml", state: "state" } });
  });

  it("commits only the state folder with a bot identity and uploads nothing", () => {
    const text = read("github-actions.yml");
    const commit = workflow.jobs.scout?.steps.find((s) => s.name === "Commit state")?.run ?? "";
    expect(commit).toContain("git add state");
    expect(commit).toContain("scout-bot");
    expect(text).not.toContain("upload-artifact");
  });

  it("keeps the write token off disk until the commit step", () => {
    const steps = workflow.jobs.scout?.steps ?? [];
    const checkout = steps.find((s) => s.uses?.startsWith("actions/checkout"));
    expect(checkout).toMatchObject({ with: { "persist-credentials": false } });
    const commit = steps.find((s) => s.name === "Commit state");
    expect(commit?.env).toEqual({ GITHUB_TOKEN: "${{ github.token }}" });
    expect(commit?.run).toContain('git push "https://x-access-token:${GITHUB_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" HEAD');
    expect(steps.find((s) => s.name === "Run scout")?.env ?? {}).not.toHaveProperty("GITHUB_TOKEN");
  });

  it("keeps secrets and the issues permission commented out until needed", () => {
    const run = workflow.jobs.scout?.steps.find((s) => s.name === "Run scout");
    expect(run?.env ?? {}).not.toHaveProperty("ANTHROPIC_API_KEY");
    expect(read("github-actions.yml")).toMatch(/^\s*# ANTHROPIC_API_KEY: \$\{\{ secrets\.ANTHROPIC_API_KEY \}\}/m);
    expect(read("github-actions.yml")).toMatch(/^\s*# issues: write/m);
  });

  it("explains dropped runs and the 60-day rule", () => {
    const text = read("github-actions.yml");
    expect(text).toMatch(/delay or drop scheduled runs/);
    expect(text).toMatch(/last COMPLETED run, so a dropped run loses nothing/);
    expect(text).toMatch(/60 days/);
  });

  it("is the same workflow that scout init writes for the jobs pipeline", () => {
    expect(read("github-actions.yml")).toBe(workflowTemplate("jobs"));
  });
});

describe("local runner examples", () => {
  it("run-scout.sh is strict, executable, cds into the repo and appends to a log", () => {
    const sh = read("run-scout.sh");
    expect(sh.startsWith("#!/usr/bin/env bash\n")).toBe(true);
    expect(sh).toContain("set -euo pipefail");
    expect(sh).toMatch(/^cd "\$repo"$/m);
    expect(sh).toContain('>> "$repo/scout.log" 2>&1');
    expect(sh).toContain('scout run "$pipeline" --state state');
    expect(statSync(join(dir, "run-scout.sh")).mode & 0o111).not.toBe(0);
  });

  it("cron.txt has two weekday lines that call run-scout.sh", () => {
    const lines = read("cron.txt").split("\n").filter((l) => /^\d/.test(l));
    expect(lines).toHaveLength(2);
    for (const l of lines) expect(l).toMatch(/^\d+ [\d,]+ \* \* 1-5 \S+\/run-scout\.sh \S+ pipelines\/jobs\.yml$/);
  });

  it("the launchd plist runs the script on weekdays only", () => {
    const plist = read("com.example.scout.plist");
    expect(plist).toContain("<string>com.example.scout</string>");
    expect(plist).toContain("run-scout.sh");
    const weekdays = [...plist.matchAll(/<key>Weekday<\/key><integer>(\d)<\/integer>/g)].map((m) => Number(m[1]));
    expect(new Set(weekdays)).toEqual(new Set([1, 2, 3, 4, 5]));
    expect(weekdays).toHaveLength(10);
    // Tags balance, so the plist is well formed enough for launchctl.
    const opens = (plist.match(/<(dict|array)>/g) ?? []).length;
    const closes = (plist.match(/<\/(dict|array)>/g) ?? []).length;
    expect(opens).toBe(closes);
  });
});
