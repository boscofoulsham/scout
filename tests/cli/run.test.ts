import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { CliDeps } from "../../src/commands/shared.ts";
import type { HttpClient, ModelClient } from "../../src/types.ts";
import { FIXTURE_PIPELINE, MODEL_PIPELINE, NOW, emptyDigest, harness, memoryStore, runSummary, sentinelHttp } from "./helpers.ts";

type RunArgs = Parameters<CliDeps["runPipeline"]>;

function setup(cwd?: string, summary = runSummary()) {
  const h = harness({ cwd });
  const store = memoryStore(h.io.cwd);
  const calls = { run: [] as RunArgs[], notify: [] as unknown[][], replay: [] as string[], record: [] as string[], storeRoots: [] as string[] };
  const live = sentinelHttp("live");
  const deps: Partial<CliDeps> = {
    fileStore: (root) => {
      calls.storeRoots.push(root);
      return store;
    },
    liveHttp: () => live,
    replayHttp: (dir) => {
      calls.replay.push(dir);
      return sentinelHttp("replay");
    },
    recordingHttp: (inner, dir) => {
      calls.record.push(dir);
      expect(inner).toBe(live);
      return sentinelHttp("record");
    },
    runPipeline: async (...args) => {
      calls.run.push(args);
      return summary;
    },
    renderDigestMarkdown: () => "# digest",
    notify: async (...args) => {
      calls.notify.push(args);
      return ["stdout: delivered"];
    },
  };
  return { h, deps, calls, live };
}

describe("scout run", () => {
  it("runs, notifies and prints a short summary", async () => {
    const { h, deps, calls, live } = setup();
    expect(await h.run(["run", FIXTURE_PIPELINE], deps)).toBe(0);
    const [loaded, runDeps] = calls.run[0] as RunArgs;
    expect(loaded.pipeline.name).toBe("jobs");
    expect(runDeps.ctx.http).toBe(live);
    expect(runDeps.model).toBeNull();
    expect(calls.storeRoots).toEqual([resolve(h.io.cwd, ".scout")]);
    expect(calls.notify).toHaveLength(1);
    expect(h.stdout()).toContain("jobs: run run-1 completed");
    expect(h.stdout()).toContain("3 new leads, 1 closed (1 fit, 2 stretch)");
    expect(h.stdout()).toContain("digest: /state/jobs/digests/2026-12-09.md");
    expect(h.stdout()).toContain("warnings: 0");
    expect(h.stderr()).toContain("stdout: delivered");
  });

  it("uses --state relative to the working folder", async () => {
    const { h, deps, calls } = setup();
    await h.run(["run", FIXTURE_PIPELINE, "--state", "state"], deps);
    expect(calls.storeRoots).toEqual([join(h.io.cwd, "state")]);
  });

  it("fixes the clock with --now", async () => {
    const { h, deps, calls } = setup();
    await h.run(["run", FIXTURE_PIPELINE, "--now", "2026-01-02T03:04:05Z"], deps);
    const ctx = (calls.run[0] as RunArgs)[1].ctx;
    expect(ctx.now().toISOString()).toBe("2026-01-02T03:04:05.000Z");
    expect(ctx.now()).not.toBe(ctx.now()); // a fresh Date each call, never a shared mutable one
  });

  it("rejects a --now that is not a date", async () => {
    const { h, deps } = setup();
    expect(await h.run(["run", FIXTURE_PIPELINE, "--now", "tomorrow"], deps)).toBe(2);
    expect(h.stderr()).toContain("--now");
  });

  it("skips notification with --no-notify", async () => {
    const { h, deps, calls } = setup();
    expect(await h.run(["run", FIXTURE_PIPELINE, "--no-notify"], deps)).toBe(0);
    expect(calls.notify).toHaveLength(0);
  });

  it("prints only the RunSummary JSON on stdout with --json", async () => {
    const { h, deps, calls } = setup();
    expect(await h.run(["run", FIXTURE_PIPELINE, "--json"], deps)).toBe(0);
    expect(JSON.parse(h.stdout())).toEqual(runSummary());
    const notifyDeps = (calls.notify[0] as unknown[])[3] as { stdout: (s: string) => void };
    notifyDeps.stdout("channel output");
    expect(h.stdout()).not.toContain("channel output");
    expect(h.stderr()).toContain("channel output");
  });

  it("replays from <pipeline folder>/fixtures by default", async () => {
    const { h, deps, calls } = setup();
    expect(await h.run(["run", FIXTURE_PIPELINE, "--replay"], deps)).toBe(0);
    expect(calls.replay).toEqual([join(resolve(FIXTURE_PIPELINE, ".."), "fixtures")]);
    expect(((calls.run[0] as RunArgs)[1].ctx.http as HttpClient & { name: string }).name).toBe("replay");
  });

  it("does not swallow the pipeline path after a bare --replay", async () => {
    const { h, deps, calls } = setup();
    expect(await h.run(["run", "--replay", FIXTURE_PIPELINE], deps)).toBe(0);
    expect(calls.run).toHaveLength(1);
  });

  it("takes a replay folder from --replay=dir and from --replay dir", async () => {
    const a = setup();
    await a.h.run(["run", FIXTURE_PIPELINE, "--replay=fx"], a.deps);
    expect(a.calls.replay).toEqual([join(a.h.io.cwd, "fx")]);
    const b = setup();
    await b.h.run(["run", FIXTURE_PIPELINE, "--replay", "fx2"], b.deps);
    expect(b.calls.replay).toEqual([join(b.h.io.cwd, "fx2")]);
  });

  it("records through the live client with --record", async () => {
    const { h, deps, calls } = setup();
    expect(await h.run(["run", FIXTURE_PIPELINE, "--record=out"], deps)).toBe(0);
    expect(calls.record).toEqual([join(h.io.cwd, "out")]);
    expect(((calls.run[0] as RunArgs)[1].ctx.http as HttpClient & { name: string }).name).toBe("record");
  });

  it("with --record, gives notification channels and the model the plain live client, so secrets never reach a fixture", async () => {
    const { h, deps, calls, live } = setup();
    const modelHttp: HttpClient[] = [];
    const modelFromEnv: CliDeps["modelFromEnv"] = (_env, http) => {
      modelHttp.push(http);
      return { model: "claude-haiku-5-5", complete: async () => "" };
    };
    expect(await h.run(["run", MODEL_PIPELINE, "--record"], { ...deps, modelFromEnv })).toBe(0);
    expect(((calls.run[0] as RunArgs)[1].ctx.http as HttpClient & { name: string }).name).toBe("record");
    expect(modelHttp).toEqual([live]);
    const notifyDeps = (calls.notify[0] as unknown[])[3] as { http: HttpClient };
    expect(notifyDeps.http).toBe(live);
  });

  it("uses one live client for sources, notification and the model on a plain run", async () => {
    const { h, deps, calls, live } = setup();
    const modelHttp: HttpClient[] = [];
    const modelFromEnv: CliDeps["modelFromEnv"] = (_env, http) => {
      modelHttp.push(http);
      return null;
    };
    await h.run(["run", MODEL_PIPELINE], { ...deps, modelFromEnv });
    expect((calls.run[0] as RunArgs)[1].ctx.http).toBe(live);
    expect(modelHttp).toEqual([live]);
    expect(((calls.notify[0] as unknown[])[3] as { http: HttpClient }).http).toBe(live);
    expect(calls.record).toEqual([]);
  });

  it("refuses --replay together with --record", async () => {
    const { h, deps } = setup();
    expect(await h.run(["run", FIXTURE_PIPELINE, "--replay", "--record"], deps)).toBe(2);
    expect(h.stderr()).toContain("not both");
  });

  it("reports a skipped model when the pipeline enables one and no key is set", async () => {
    const { h, deps, calls } = setup();
    expect(await h.run(["run", MODEL_PIPELINE], { ...deps, modelFromEnv: () => null })).toBe(0);
    expect(h.stderr()).toContain("model scoring skipped: ANTHROPIC_API_KEY not set");
    expect((calls.run[0] as RunArgs)[1].model).toBeNull();
  });

  it("passes the model through when a key is set, and never builds one for pipelines that do not ask", async () => {
    const fake: ModelClient = { model: "claude-haiku-5-5", complete: async () => "" };
    const seen: Record<string, string | undefined>[] = [];
    const modelFromEnv: CliDeps["modelFromEnv"] = (env) => {
      seen.push(env);
      return fake;
    };
    const a = setup();
    await a.h.run(["run", MODEL_PIPELINE], { ...a.deps, modelFromEnv });
    expect((a.calls.run[0] as RunArgs)[1].model).toBe(fake);
    expect(a.h.stderr()).not.toContain("skipped");

    const b = setup();
    await b.h.run(["run", FIXTURE_PIPELINE], { ...b.deps, modelFromEnv });
    expect(seen).toHaveLength(1);
  });

  it("lists warnings on stderr and counts them in the summary", async () => {
    const { h, deps } = setup(undefined, runSummary({ warnings: ["board 404: acme-demo"] }));
    expect(await h.run(["run", FIXTURE_PIPELINE], deps)).toBe(0);
    expect(h.stderr().split("board 404: acme-demo")).toHaveLength(2);
    expect(h.stderr()).toContain("warning: board 404: acme-demo");
    expect(h.stdout()).toContain("warnings: 1");
  });

  it("splits fetched items into merged, already known and on the seen list, and hides zero rare counts", async () => {
    const counts = { fetched: 27, merged: 2, known: 20, duplicatesSkipped: 1, skipped: 0, resurfaced: 0, fit: 3, stretch: 1, nearMiss: 0, reject: 0, warmNoRole: 0, followUps: 0 };
    const quiet = setup(undefined, runSummary({ newLeadIds: ["a", "b", "c", "d"], digest: emptyDigest({ counts }) }));
    expect(await quiet.h.run(["run", FIXTURE_PIPELINE], quiet.deps)).toBe(0);
    expect(quiet.h.stdout()).toContain(
      "4 new leads, 1 closed (27 fetched, 2 merged as duplicates, 20 already known, 1 on the seen list, 3 fit, 1 stretch, 0 near-miss, 0 reject, 0 warm (no role yet), 0 follow-ups due)",
    );

    const busy = setup(undefined, runSummary({ digest: emptyDigest({ counts: { ...counts, skipped: 1, resurfaced: 2 } }) }));
    expect(await busy.h.run(["run", FIXTURE_PIPELINE], busy.deps)).toBe(0);
    expect(busy.h.stdout()).toContain("1 on the seen list, 1 skipped (no URL or title), 2 surfaced again (removed from the seen list), 3 fit");
  });

  it("exits 1 when the run failed", async () => {
    const failed = runSummary();
    failed.run.status = "failed";
    const { h, deps } = setup(undefined, failed);
    expect(await h.run(["run", FIXTURE_PIPELINE], deps)).toBe(1);
  });

  it("exits 1 when the pipeline run throws", async () => {
    const { h, deps } = setup();
    expect(await h.run(["run", FIXTURE_PIPELINE], { ...deps, runPipeline: async () => { throw new Error("network down"); } })).toBe(1);
    expect(h.stderr()).toContain("network down");
  });

  it("exits 2 without a pipeline file, with two, or with a missing one", async () => {
    const { h, deps } = setup();
    expect(await h.run(["run"], deps)).toBe(2);
    expect(await h.run(["run", "a.yml", "b.yml"], deps)).toBe(2);
    const loadReal = await import("../../src/config/load.ts");
    expect(await h.run(["run", "missing.yml"], { ...deps, loadPipeline: loadReal.loadPipeline })).toBe(2);
    expect(h.stderr()).toContain("cannot read pipeline file");
  });

  it("uses the injected clock for the store when --now is absent", async () => {
    const { h, deps, calls } = setup();
    await h.run(["run", FIXTURE_PIPELINE], deps);
    expect((calls.run[0] as RunArgs)[1].ctx.now()).toEqual(NOW);
  });
});
