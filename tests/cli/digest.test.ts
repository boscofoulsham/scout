import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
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
