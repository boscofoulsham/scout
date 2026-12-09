import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CliDeps, ServeModule } from "../../src/commands/shared.ts";
import { loadPipeline } from "../../src/config/load.ts";
import { FIXTURE_PIPELINE, MODEL_PIPELINE, harness, memoryStore, tempDir } from "./helpers.ts";

function setup(cwd?: string) {
  const h = harness({ cwd });
  const server = { tag: "server" } as unknown as ReturnType<CliDeps["createScoutMcpServer"]>;
  const created: Parameters<CliDeps["createScoutMcpServer"]>[0][] = [];
  const served = { stdio: 0, http: [] as { port: number; host: string }[] };
  const serve: ServeModule = {
    serveStdio: async (s) => {
      expect(s).toBe(server);
      served.stdio++;
    },
    serveHttp: async (make, opts) => {
      expect(make()).toBe(server);
      served.http.push(opts);
    },
  };
  const deps: Partial<CliDeps> = {
    loadPipeline,
    fileStore: () => memoryStore(tempDir()),
    createScoutMcpServer: (opts) => {
      created.push(opts);
      return server;
    },
    loadServe: async () => serve,
  };
  return { h, deps, created, served };
}

describe("scout mcp", () => {
  it("serves stdio by default and keeps stdout free for the protocol", async () => {
    const { h, deps, created, served } = setup();
    expect(await h.run(["mcp", "--pipeline", FIXTURE_PIPELINE], deps)).toBe(0);
    expect(served.stdio).toBe(1);
    expect(created[0]?.pipelines.map((p) => p.pipeline.name)).toEqual(["jobs"]);
    expect(h.stdout()).toBe("");
    expect(h.stderr()).toContain("serving jobs on stdio");
  });

  it("serves several pipelines", async () => {
    const { h, deps, created } = setup();
    await h.run(["mcp", "--pipeline", FIXTURE_PIPELINE, "--pipeline", MODEL_PIPELINE], deps);
    expect(created[0]?.pipelines).toHaveLength(2);
  });

  it("serves HTTP on a given port and host", async () => {
    const { h, deps, served } = setup();
    expect(await h.run(["mcp", "--pipeline", FIXTURE_PIPELINE, "--http", "9001", "--host", "0.0.0.0"], deps)).toBe(0);
    expect(served.http).toEqual([{ port: 9001, host: "0.0.0.0" }]);
    expect(served.stdio).toBe(0);
  });

  it("defaults to a local-only address and port 8787 for a bare --http", async () => {
    const { h, deps, served } = setup();
    expect(await h.run(["mcp", "--http", "--pipeline", FIXTURE_PIPELINE], deps)).toBe(0);
    expect(served.http).toEqual([{ port: 8787, host: "127.0.0.1" }]);
  });

  it("finds pipelines/*.yml in the working folder when none are named", async () => {
    const cwd = tempDir();
    mkdirSync(join(cwd, "pipelines"));
    writeFileSync(join(cwd, "pipelines", "jobs.yml"), (await import("node:fs")).readFileSync(FIXTURE_PIPELINE));
    const { h, deps, created } = setup(cwd);
    expect(await h.run(["mcp"], deps)).toBe(0);
    expect(created[0]?.pipelines[0]?.file).toBe(join(cwd, "pipelines", "jobs.yml"));
  });

  it("exits 2 with nothing to serve, a bad port, --host without --http or a stray argument", async () => {
    const { h, deps } = setup();
    expect(await h.run(["mcp"], deps)).toBe(2);
    expect(await h.run(["mcp", "--pipeline", FIXTURE_PIPELINE, "--http=99999"], deps)).toBe(2);
    expect(await h.run(["mcp", "--pipeline", FIXTURE_PIPELINE, "--host", "0.0.0.0"], deps)).toBe(2);
    expect(await h.run(["mcp", FIXTURE_PIPELINE], deps)).toBe(2);
  });

  it("exits 1 with a clear message when the transports are missing", async () => {
    const { h, deps } = setup();
    const missing = { ...deps, loadServe: async () => { throw new Error("Cannot find module serve.ts"); } };
    expect(await h.run(["mcp", "--pipeline", FIXTURE_PIPELINE], missing)).toBe(1);
    expect(h.stderr()).toContain("transports are not available");
  });
});
