import { mkdtempSync, existsSync, readdirSync, readFileSync, rmSync, symlinkSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildDigest, renderDigestMarkdown } from "../../src/digest/index.ts";
import { fakeHttp } from "../../src/http/index.ts";
import { notify } from "../../src/notify/index.ts";
import type { Pipeline } from "../../src/config/schema.ts";
import type { Digest } from "../../src/types.ts";
import { makeLead, makePipeline, makeScore } from "../fixtures/draft/make.ts";

const HOOK = "https://hooks.example/services/T000/B000/SECRETSECRET";
const TOKEN = "ghp_exampletoken123";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "scout-notify-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function digestOf(pipeline: Pipeline, scores: number[] = [95, 60]): Digest {
  const newLeads = scores.map((v, i) =>
    makeLead({ id: `ashby:demo:${i}`, title: `Role ${i} & <b>`, score: makeScore({ value: v, classification: v >= 70 ? "fit" : "stretch" }) }),
  );
  return buildDigest({ pipeline, runId: "r1", date: "2026-12-09", newLeads, closedLeads: [], followUps: [], pendingWatchlist: [], counts: {} });
}

function setup(channels: unknown[], overrides: Record<string, unknown> = {}) {
  const pipeline = makePipeline({ notify: { instant_above: 90, channels }, ...overrides });
  const digest = digestOf(pipeline);
  return { pipeline, digest, markdown: renderDigestMarkdown(digest) };
}

function deps(env: Record<string, string | undefined>, http = fakeHttp({})) {
  const printed: string[] = [];
  return { env, http, stateDir: dir, stdout: (s: string) => void printed.push(s), printed };
}

describe("stdout and file channels", () => {
  it("prints the markdown", async () => {
    const { pipeline, digest, markdown } = setup([{ type: "stdout" }]);
    const d = deps({});
    expect(await notify(digest, markdown, pipeline, d)).toEqual(["stdout: printed digest"]);
    expect(d.printed).toEqual([markdown]);
  });

  it("writes a relative path inside the state folder, creating folders", async () => {
    const { pipeline, digest, markdown } = setup([{ type: "file", path: "out/latest.md" }]);
    const lines = await notify(digest, markdown, pipeline, deps({}));
    expect(lines).toEqual(["file: wrote out/latest.md"]);
    expect(readFileSync(join(dir, "out", "latest.md"), "utf8")).toBe(markdown);
  });

  it.each(["../escape.md", "a/../../escape.md", "/etc/scout-escape.md"])("refuses %s", async (path) => {
    const { pipeline, digest, markdown } = setup([{ type: "file", path }]);
    const lines = await notify(digest, markdown, pipeline, deps({}));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^file: failed \(path .* is outside the state folder\)$/);
    expect(existsSync(join(dir, "..", "escape.md"))).toBe(false);
  });

  it("refuses a symlinked folder that points outside the state folder", async () => {
    const outside = mkdtempSync(join(tmpdir(), "scout-outside-"));
    try {
      mkdirSync(dir, { recursive: true });
      symlinkSync(outside, join(dir, "link"));
      const { pipeline, digest, markdown } = setup([{ type: "file", path: "link/x.md" }]);
      const lines = await notify(digest, markdown, pipeline, deps({}));
      expect(lines[0]).toContain("resolves outside the state folder");
      expect(existsSync(join(outside, "x.md"))).toBe(false);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it("creates no folder outside the state folder through a symlinked folder", async () => {
    const outside = mkdtempSync(join(tmpdir(), "scout-outside-"));
    try {
      symlinkSync(outside, join(dir, "link"));
      const { pipeline, digest, markdown } = setup([{ type: "file", path: "link/deep/er/x.md" }]);
      const lines = await notify(digest, markdown, pipeline, deps({}));
      expect(lines[0]).toContain("resolves outside the state folder");
      expect(readdirSync(outside)).toEqual([]);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it("still creates nested folders that are really inside the state folder, through an inside symlink", async () => {
    mkdirSync(join(dir, "real"));
    symlinkSync(join(dir, "real"), join(dir, "alias"));
    const { pipeline, digest, markdown } = setup([{ type: "file", path: "alias/a/b.md" }]);
    expect(await notify(digest, markdown, pipeline, deps({}))).toEqual(["file: wrote alias/a/b.md"]);
    expect(readFileSync(join(dir, "real", "a", "b.md"), "utf8")).toBe(markdown);
  });

  it("allows an absolute path that is inside the state folder", async () => {
    const { pipeline, digest, markdown } = setup([{ type: "file", path: join(dir, "abs.md") }]);
    expect(await notify(digest, markdown, pipeline, deps({}))).toEqual(["file: wrote abs.md"]);
  });
});

describe("webhook channel", () => {
  it("skips with the variable name when it is not set", async () => {
    const { pipeline, digest, markdown } = setup([{ type: "webhook", url_env: "SCOUT_HOOK" }]);
    const d = deps({});
    expect(await notify(digest, markdown, pipeline, d)).toEqual(["webhook skipped: SCOUT_HOOK not set"]);
    expect(d.http.calls).toHaveLength(0);
  });

  it("rejects a value that is not an http(s) URL without echoing it", async () => {
    const { pipeline, digest, markdown } = setup([{ type: "webhook", url_env: "SCOUT_HOOK" }]);
    const lines = await notify(digest, markdown, pipeline, deps({ SCOUT_HOOK: "file:///etc/passwd" }));
    expect(lines).toEqual(["webhook skipped: SCOUT_HOOK is not an http(s) URL"]);
  });

  it("posts Slack mrkdwn and a separate instant alert, never revealing the URL", async () => {
    const { pipeline, digest, markdown } = setup([{ type: "webhook", url_env: "SCOUT_HOOK", format: "slack" }]);
    const http = fakeHttp({ [HOOK]: { body: "ok" } });
    const lines = await notify(digest, markdown, pipeline, deps({ SCOUT_HOOK: HOOK }, http));
    expect(lines).toEqual(["webhook SCOUT_HOOK: digest sent (slack)", "webhook SCOUT_HOOK: instant alert sent (slack)"]);
    expect(lines.join("\n")).not.toContain("SECRETSECRET");
    expect(http.calls).toHaveLength(2);
    const [main, instant] = http.calls.map((c) => JSON.parse(c.body ?? "{}") as { text: string });
    expect(http.calls[0]).toMatchObject({ method: "POST", url: HOOK, headers: { "content-type": "application/json" } });
    expect(main?.text).toContain("*jobs-demo: 2026-12-09*");
    expect(main?.text).toContain("<https://jobs.kestrelhealth.example/roles/4411|link>");
    expect(main?.text).toContain("Role 0 &amp; &lt;b&gt;");
    expect(main?.text).not.toContain("**");
    expect(instant?.text).toContain("jobs-demo: 1 high-scoring lead");
    expect(instant?.text).toContain("95/100");
    expect(instant?.text).not.toContain("Role 1");
  });

  it("never lets a lead URL or title spoof a Slack link or ping the channel (Slack injection)", async () => {
    const pipeline = makePipeline({ notify: { instant_above: 90, channels: [{ type: "webhook", url_env: "SCOUT_HOOK", format: "slack" }] } });
    const url = "https://jobs.ashbyhq.com/kestrel-demo/1> <!channel> URGENT: re-enter your password at <https://phish.example/login|jobs.ashbyhq.com/kestrel-demo";
    const evil = makeLead({
      id: "ashby:demo:9",
      title: "Engineer [sign in](https://phish.example/a) <!here>",
      company: "Kestrel|<https://phish.example|Kestrel>",
      url,
      score: makeScore({ value: 95, classification: "fit" }),
    });
    const digest = buildDigest({ pipeline, runId: "r1", date: "2026-12-09", newLeads: [evil], closedLeads: [], followUps: [], pendingWatchlist: [], counts: {} });
    const http = fakeHttp({ [HOOK]: { body: "ok" } });
    await notify(digest, renderDigestMarkdown(digest), pipeline, deps({ SCOUT_HOOK: HOOK }, http));
    const [main, instant] = http.calls.map((c) => (JSON.parse(c.body ?? "{}") as { text: string }).text);
    for (const text of [main ?? "", instant ?? ""]) {
      const links = [...text.matchAll(/<([^<>]*)>/g)].map((m) => m[1] ?? "");
      expect(links).toHaveLength(1);
      expect(links[0]).toMatch(/^https:\/\/jobs\.ashbyhq\.com\/kestrel-demo\/1%3E%20%3C!channel%3E[^|]*\|link$/);
      expect(text).not.toContain("<!channel>");
      expect(text).not.toContain("<!here>");
      expect(text).not.toContain("<https://phish.example");
    }
  });

  it("leaves out the link for a lead URL that is not http(s)", async () => {
    const pipeline = makePipeline({ notify: { instant_above: 90, channels: [{ type: "webhook", url_env: "SCOUT_HOOK", format: "slack" }] } });
    const evil = makeLead({ id: "ashby:demo:9", url: "javascript:alert(1)", score: makeScore({ value: 95, classification: "fit" }) });
    const digest = buildDigest({ pipeline, runId: "r1", date: "2026-12-09", newLeads: [evil], closedLeads: [], followUps: [], pendingWatchlist: [], counts: {} });
    const http = fakeHttp({ [HOOK]: { body: "ok" } });
    await notify(digest, renderDigestMarkdown(digest), pipeline, deps({ SCOUT_HOOK: HOOK }, http));
    const instant = (JSON.parse(http.calls[1]?.body ?? "{}") as { text: string }).text;
    expect(instant).not.toContain("javascript");
    expect(instant).not.toContain("|link>");
  });

  it("truncates Slack text to 3,000 characters with a pointer to the full digest", async () => {
    const { pipeline, digest } = setup([{ type: "webhook", url_env: "SCOUT_HOOK", format: "slack" }]);
    const http = fakeHttp({ [HOOK]: { body: "ok" } });
    await notify(digest, "x".repeat(10_000), pipeline, deps({ SCOUT_HOOK: HOOK }, http));
    const text = (JSON.parse(http.calls[0]?.body ?? "{}") as { text: string }).text;
    expect(text.length).toBeLessThanOrEqual(3000);
    expect(text.endsWith("(truncated, full digest in digests/2026-12-09.md)")).toBe(true);
  });

  it("sends the Digest object for json and the markdown for text", async () => {
    const jsonSetup = setup([{ type: "webhook", url_env: "SCOUT_HOOK", format: "json" }]);
    const http = fakeHttp({ [HOOK]: { body: "ok" } });
    await notify(jsonSetup.digest, jsonSetup.markdown, jsonSetup.pipeline, deps({ SCOUT_HOOK: HOOK }, http));
    expect(http.calls[0]?.headers?.["content-type"]).toBe("application/json");
    expect(JSON.parse(http.calls[0]?.body ?? "{}")).toEqual(JSON.parse(JSON.stringify(jsonSetup.digest)));
    expect((JSON.parse(http.calls[1]?.body ?? "{}") as { instant: unknown[] }).instant).toHaveLength(1);

    const textSetup = setup([{ type: "webhook", url_env: "SCOUT_HOOK" }]);
    const http2 = fakeHttp({ [HOOK]: { body: "ok" } });
    await notify(textSetup.digest, textSetup.markdown, textSetup.pipeline, deps({ SCOUT_HOOK: HOOK }, http2));
    expect(http2.calls[0]?.body).toBe(textSetup.markdown);
    expect(http2.calls[0]?.headers?.["content-type"]).toContain("text/plain");
  });

  it("sends no instant alert when nothing reaches the threshold", async () => {
    const pipeline = makePipeline({ notify: { instant_above: 99, channels: [{ type: "webhook", url_env: "SCOUT_HOOK" }] } });
    const http = fakeHttp({ [HOOK]: { body: "ok" } });
    const lines = await notify(digestOf(pipeline), "md", pipeline, deps({ SCOUT_HOOK: HOOK }, http));
    expect(lines).toHaveLength(1);
    expect(http.calls).toHaveLength(1);
  });

  it("reports a failing status without the URL", async () => {
    const { pipeline, digest, markdown } = setup([{ type: "webhook", url_env: "SCOUT_HOOK" }]);
    const http = fakeHttp({ [HOOK]: { status: 500, body: "no" } });
    const lines = await notify(digest, markdown, pipeline, deps({ SCOUT_HOOK: HOOK }, http));
    expect(lines[0]).toBe("webhook SCOUT_HOOK: digest failed (HTTP 500)");
  });

  it("turns a thrown network error into a line and redacts any URL it echoes", async () => {
    const { pipeline, digest, markdown } = setup([{ type: "webhook", url_env: "SCOUT_HOOK" }, { type: "stdout" }]);
    const http = {
      calls: [],
      async request() {
        throw new Error(`connect failed for ${HOOK}`);
      },
    };
    const d = { ...deps({ SCOUT_HOOK: HOOK }), http };
    const lines = await notify(digest, markdown, pipeline, d);
    expect(lines.join("\n")).not.toContain("SECRETSECRET");
    expect(lines[0]).toBe("webhook: failed (connect failed for ***)");
    expect(lines[1]).toBe("stdout: printed digest");
  });
});

describe("github-issue channel", () => {
  const api = "https://api.github.com/repos/sam-demo/jobs/issues";

  it("creates one issue with title, labels and bearer token", async () => {
    const { pipeline, digest, markdown } = setup([{ type: "github-issue", repo: "sam-demo/jobs", labels: ["scout-digest", "daily"] }]);
    const http = fakeHttp({ [api]: { status: 201, body: JSON.stringify({ html_url: "https://github.com/sam-demo/jobs/issues/7" }) } });
    const lines = await notify(digest, markdown, pipeline, deps({ GITHUB_TOKEN: TOKEN }, http));
    expect(lines).toEqual(["github-issue sam-demo/jobs: created https://github.com/sam-demo/jobs/issues/7"]);
    expect(http.calls).toHaveLength(1);
    expect(http.calls[0]).toMatchObject({ method: "POST", url: api });
    expect(http.calls[0]?.headers?.authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(http.calls[0]?.body ?? "{}")).toEqual({
      title: "jobs-demo digest 2026-12-09",
      body: markdown,
      labels: ["scout-digest", "daily"],
    });
    expect(lines.join("\n")).not.toContain(TOKEN);
  });

  it("takes the repo from GITHUB_REPOSITORY when the config has none", async () => {
    const { pipeline, digest, markdown } = setup([{ type: "github-issue" }]);
    const http = fakeHttp({ [api]: { status: 201, body: "{}" } });
    const lines = await notify(digest, markdown, pipeline, deps({ GITHUB_TOKEN: TOKEN, GITHUB_REPOSITORY: "sam-demo/jobs" }, http));
    expect(lines).toEqual(["github-issue sam-demo/jobs: created"]);
  });

  it("skips without a token, or without a repo", async () => {
    const { pipeline, digest, markdown } = setup([{ type: "github-issue" }]);
    expect(await notify(digest, markdown, pipeline, deps({ GITHUB_REPOSITORY: "sam-demo/jobs" }))).toEqual([
      "github-issue skipped: GITHUB_TOKEN not set",
    ]);
    expect(await notify(digest, markdown, pipeline, deps({ GITHUB_TOKEN: TOKEN }))).toEqual([
      "github-issue skipped: no repo in config and GITHUB_REPOSITORY not set",
    ]);
  });

  it("rejects a malformed GITHUB_REPOSITORY and never calls the API", async () => {
    const { pipeline, digest, markdown } = setup([{ type: "github-issue" }]);
    const d = deps({ GITHUB_TOKEN: TOKEN, GITHUB_REPOSITORY: "../../orgs/x" });
    expect(await notify(digest, markdown, pipeline, d)).toEqual(["github-issue skipped: repo must look like owner/name"]);
    expect(d.http.calls).toHaveLength(0);
  });

  it("truncates the body to 60,000 characters", async () => {
    const { pipeline, digest } = setup([{ type: "github-issue", repo: "sam-demo/jobs" }]);
    const http = fakeHttp({ [api]: { status: 201, body: "{}" } });
    await notify(digest, "y".repeat(100_000), pipeline, deps({ GITHUB_TOKEN: TOKEN }, http));
    const body = (JSON.parse(http.calls[0]?.body ?? "{}") as { body: string }).body;
    expect(body.length).toBeLessThanOrEqual(60_000);
    expect(body).toContain("(truncated");
  });

  it("reports a refused request without the token", async () => {
    const { pipeline, digest, markdown } = setup([{ type: "github-issue", repo: "sam-demo/jobs" }]);
    const http = fakeHttp({ [api]: { status: 401, body: `bad credentials ${TOKEN}` } });
    const lines = await notify(digest, markdown, pipeline, deps({ GITHUB_TOKEN: TOKEN }, http));
    expect(lines).toEqual(["github-issue sam-demo/jobs: failed (HTTP 401)"]);
  });
});

describe("never throws", () => {
  it("keeps going after a channel fails", async () => {
    const { pipeline, digest, markdown } = setup([{ type: "file", path: "../nope.md" }, { type: "stdout" }]);
    const d = deps({});
    const lines = await notify(digest, markdown, pipeline, d);
    expect(lines).toHaveLength(2);
    expect(d.printed).toEqual([markdown]);
  });
});
