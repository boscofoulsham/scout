import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { INIT_KINDS, inboxTemplate, pipelineTemplate, workflowTemplate } from "../../src/commands/init.ts";
import { parsePipeline } from "../../src/config/load.ts";
import { harness } from "./helpers.ts";

describe("pipeline templates", () => {
  it.each(INIT_KINDS)("%s parses against the schema", (kind) => {
    const pipeline = parsePipeline(pipelineTemplate(kind), `${kind}.yml`);
    expect(pipeline.name).toBe(kind);
    expect(pipeline.profile.name).not.toBe("");
    expect(pipeline.criteria.must.length).toBeGreaterThan(0);
  });

  it.each(INIT_KINDS)("%s uses only fictional data and plain punctuation", (kind) => {
    const text = pipelineTemplate(kind);
    expect(text).not.toContain("\u2014");
    for (const url of text.match(/https?:\/\/[^\s"']+/g) ?? []) {
      expect(url).toMatch(/\.example\b|github\.com\/boscofoulsham\/scout|npx/);
    }
    expect(text).toMatch(/fictional/i);
  });

  it.each(INIT_KINDS)("%s enables only the watchlist and the example csv, with signals off", (kind) => {
    const pipeline = parsePipeline(pipelineTemplate(kind), `${kind}.yml`);
    expect(pipeline.sources.map((x) => x.type)).toEqual(["watchlist", "csv"]);
    expect(pipeline.watchlist).toEqual([]);
    expect(pipeline.signals).toMatchObject({ auto_add: false, warm_leads: false });
    expect(pipelineTemplate(kind)).not.toMatch(/london|kestrel/i);
  });

  it.each(INIT_KINDS)("%s ships commented examples for each other source type and says csv paths are relative", (kind) => {
    const text = pipelineTemplate(kind);
    expect(text).toMatch(/^\s*# {3}type: rss$/m);
    expect(text).toMatch(/^\s*# {3}type: funding-rss$/m);
    expect(text).toMatch(/Paths are relative to this pipeline file/);
    expect(text).toMatch(/mapping: \{ title: title/);
    expect(text).toMatch(/^# {3}- name: .*\n# {5}domain: .*\n# {3}- name: .*\n# {5}careers_url: /m);
    expect(text).toMatch(/EDIT/);
  });

  it("jobs also shows a commented ATS board", () => {
    expect(pipelineTemplate("jobs")).toMatch(/^\s*# {3}type: ashby$/m);
  });

  it.each(INIT_KINDS)("%s inbox has a header and two fictional example rows", (kind) => {
    const lines = inboxTemplate(kind).trim().split("\n");
    expect(lines[0]).toBe("title,company,url,description");
    expect(lines).toHaveLength(3);
    for (const row of lines.slice(1)) expect(row).toMatch(/https:\/\/[a-z]+\.example\b/);
  });

  it("covers the four kinds of lead between them", () => {
    expect(INIT_KINDS.map((k) => parsePipeline(pipelineTemplate(k)).kind).sort()).toEqual(["company", "investor", "partner", "role"]);
  });
});

describe("scout init", () => {
  it("writes the pipeline, the workflow and a .gitignore into a new folder", async () => {
    const h = harness();
    const target = join(h.io.cwd, "my-scout");
    expect(await h.run(["init", "my-scout"])).toBe(0);
    expect(readFileSync(join(target, "pipelines", "jobs.yml"), "utf8")).toBe(pipelineTemplate("jobs"));
    expect(readFileSync(join(target, ".github", "workflows", "scout.yml"), "utf8")).toBe(workflowTemplate("jobs"));
    expect(readFileSync(join(target, ".gitignore"), "utf8")).toContain(".scout/");
    expect(h.stdout()).toContain("wrote pipelines/jobs.yml".replace("pipelines", "my-scout/pipelines"));
    expect(h.stdout()).toContain("fill in the profile section");
    expect(h.stdout()).toContain("wrote my-scout/pipelines/inbox.csv");
    expect(readFileSync(join(target, "pipelines", "inbox.csv"), "utf8")).toBe(inboxTemplate("jobs"));
    expect(h.stdout()).toContain("scout run pipelines/jobs.yml --state state");
    expect(h.stdout()).toContain("pipelines/inbox.csv");
  });

  it("writes into the current folder and points the workflow at the chosen kind", async () => {
    const h = harness();
    expect(await h.run(["init", "--kind", "fundraising"])).toBe(0);
    const workflow = readFileSync(join(h.io.cwd, ".github", "workflows", "scout.yml"), "utf8");
    expect(workflow).toContain("pipelines: pipelines/fundraising.yml");
    expect(workflow).not.toContain("pipelines/jobs.yml");
    expect(existsSync(join(h.io.cwd, "pipelines", "fundraising.yml"))).toBe(true);
  });

  it("never overwrites an existing file and says which it skipped", async () => {
    const h = harness();
    mkdirSync(join(h.io.cwd, "pipelines"), { recursive: true });
    mkdirSync(join(h.io.cwd, ".github", "workflows"), { recursive: true });
    writeFileSync(join(h.io.cwd, "pipelines", "jobs.yml"), "mine: pipeline\n");
    writeFileSync(join(h.io.cwd, ".github", "workflows", "scout.yml"), "mine: workflow\n");
    expect(await h.run(["init"])).toBe(0);
    expect(readFileSync(join(h.io.cwd, "pipelines", "jobs.yml"), "utf8")).toBe("mine: pipeline\n");
    expect(readFileSync(join(h.io.cwd, ".github", "workflows", "scout.yml"), "utf8")).toBe("mine: workflow\n");
    expect(h.stdout()).toContain("skipped pipelines/jobs.yml (already exists)");
    expect(h.stdout()).toContain("skipped .github/workflows/scout.yml (already exists)");
    expect(h.stdout()).toContain("wrote pipelines/inbox.csv");
    expect(h.stdout()).toContain("wrote .gitignore");
  });

  it("keeps an inbox.csv you have edited", async () => {
    const h = harness();
    mkdirSync(join(h.io.cwd, "pipelines"), { recursive: true });
    writeFileSync(join(h.io.cwd, "pipelines", "inbox.csv"), "title,company,url\n");
    expect(await h.run(["init"])).toBe(0);
    expect(readFileSync(join(h.io.cwd, "pipelines", "inbox.csv"), "utf8")).toBe("title,company,url\n");
    expect(h.stdout()).toContain("skipped pipelines/inbox.csv (already exists)");
  });

  it.each(INIT_KINDS)("a fresh %s starter gives a real digest on the first offline run, ready to approve", async (kind) => {
    const h = harness();
    await h.run(["init", "--kind", kind]);
    const offline = harness({ cwd: h.io.cwd });
    const requests: string[] = [];
    const http = { request: (req: { url: string }) => Promise.reject(new Error(`unexpected request ${void requests.push(req.url)}`)) };
    const code = await offline.run(["run", `pipelines/${kind}.yml`, "--state", "state"], { liveHttp: (() => http) as never });
    expect(requests).toEqual([]);
    expect(code).toBe(0);
    expect(offline.stdout()).toMatch(/1 new fit/);
    expect(offline.stdout()).toMatch(/scout approve [0-9a-f]+/);
    expect(offline.stdout()).not.toMatch(/Source problems/);
    expect(offline.stderr()).not.toMatch(/warning/i);
  });

  it("running twice changes nothing the second time", async () => {
    const h = harness();
    await h.run(["init"]);
    const second = harness({ cwd: h.io.cwd });
    expect(await second.run(["init"])).toBe(0);
    expect(second.stdout()).not.toContain("wrote ");
    expect(second.stdout()).toContain("skipped .gitignore");
  });

  it("appends to an existing .gitignore without touching what is there", async () => {
    const h = harness();
    writeFileSync(join(h.io.cwd, ".gitignore"), "node_modules\n*.log");
    expect(await h.run(["init"])).toBe(0);
    const text = readFileSync(join(h.io.cwd, ".gitignore"), "utf8");
    expect(text.startsWith("node_modules\n*.log\n")).toBe(true);
    expect(text).toContain(".scout/");
    expect(text.match(/^\*\.log$/gm)).toHaveLength(1);
    expect(h.stdout()).toContain("updated .gitignore (added .scout/)");
  });

  it("rejects an unknown kind and extra folders with exit 2, writing nothing", async () => {
    const h = harness();
    expect(await h.run(["init", "--kind", "dating"])).toBe(2);
    expect(h.stderr()).toContain('unknown kind "dating"');
    expect(await h.run(["init", "a", "b"])).toBe(2);
    expect(existsSync(join(h.io.cwd, "pipelines"))).toBe(false);
  });

  it("produces a pipeline that scout validate accepts", async () => {
    const h = harness();
    await h.run(["init", "--kind", "partnerships"]);
    const { loadPipeline } = await import("../../src/config/load.ts");
    const v = harness({ cwd: h.io.cwd });
    expect(await v.run(["validate", "pipelines/partnerships.yml"], { loadPipeline })).toBe(0);
  });
});
