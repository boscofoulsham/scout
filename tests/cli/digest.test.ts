import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileStore } from "../../src/memory/index.ts";
import { FIXTURE_PIPELINE, harness, memoryStore, tempDir } from "./helpers.ts";

function withDigests(days: Record<string, string>) {
  const root = tempDir();
  const dir = join(root, "jobs", "digests");
  mkdirSync(dir, { recursive: true });
  for (const [day, text] of Object.entries(days)) writeFileSync(join(dir, `${day}.md`), text);
  writeFileSync(join(dir, "notes.txt"), "not a digest");
  return { root, h: harness(), deps: { fileStore: () => memoryStore(root) } };
}

describe("scout digest", () => {
  it("prints the latest digest", async () => {
    const { h, deps } = withDigests({ "2026-12-07": "# old\n", "2026-12-09": "# newest\n", "2026-12-08": "# middle\n" });
    expect(await h.run(["digest", FIXTURE_PIPELINE], deps)).toBe(0);
    expect(h.stdout()).toBe("# newest\n");
  });

  it("prints the digest for --date", async () => {
    const { h, deps } = withDigests({ "2026-12-07": "# old\n", "2026-12-09": "# newest\n" });
    expect(await h.run(["digest", FIXTURE_PIPELINE, "--date", "2026-12-07"], deps)).toBe(0);
    expect(h.stdout()).toBe("# old\n");
  });

  it("exits 1 when there is no digest for that day or none at all", async () => {
    const { h, deps } = withDigests({ "2026-12-09": "# x\n" });
    expect(await h.run(["digest", FIXTURE_PIPELINE, "--date", "2026-01-01"], deps)).toBe(1);
    expect(h.stderr()).toContain("no digest for 2026-01-01");

    const empty = harness();
    expect(await empty.run(["digest", FIXTURE_PIPELINE], { fileStore: () => memoryStore(tempDir()) })).toBe(1);
    expect(empty.stderr()).toContain('run "scout run" first');
  });

  it("rejects a malformed --date and a missing pipeline", async () => {
    const { h, deps } = withDigests({});
    expect(await h.run(["digest", FIXTURE_PIPELINE, "--date", "yesterday"], deps)).toBe(2);
    expect(await h.run(["digest"], deps)).toBe(2);
  });
});

describe("digest.dir", () => {
  const pipelineWithDir = (dir: string) => {
    const path = join(tempDir(), "daily.yml");
    writeFileSync(path, `${readFileSync(FIXTURE_PIPELINE, "utf8")}digest:\n  dir: ${dir}\n`);
    return path;
  };

  it("opens the store with the pipeline's dir, so what is written is what digest reads", async () => {
    const root = tempDir();
    const file = pipelineWithDir("daily");
    const options: unknown[] = [];
    const h = harness();
    const deps = { fileStore: (r: string, n?: () => Date, o?: { digestDir?: string }) => (options.push(o), fileStore(r, n, o)) };
    expect(await h.run(["digest", file, "--state", root], deps)).toBe(1);
    expect(options).toEqual([{ digestDir: "daily" }]);

    const written = fileStore(root, undefined, { digestDir: "daily" }).writeDigest("jobs", { date: "2026-12-09" } as never, "# daily digest\n");
    expect(written).toBe(join(root, "jobs", "daily", "2026-12-09.md"));
    const again = harness();
    expect(await again.run(["digest", file, "--state", root], deps)).toBe(0);
    expect(again.stdout()).toBe("# daily digest\n");
  });

  it("refuses a traversal value with a clear message", async () => {
    const h = harness();
    const code = await h.run(["digest", pipelineWithDir('"../../../elsewhere"'), "--state", tempDir()]);
    expect(code).not.toBe(0);
    expect(h.stderr()).toContain("digest.dir");
    expect(h.stderr()).toContain("relative folder name");
  });
});
