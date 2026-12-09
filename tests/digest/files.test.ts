import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { latestDigest, listDigests } from "../../src/digest/files.ts";

let dir = "";
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

function folder(files: string[]): string {
  dir = mkdtempSync(join(tmpdir(), "scout-digests-"));
  for (const f of files) writeFileSync(join(dir, f), f);
  return dir;
}

describe("digest files", () => {
  it("orders same-day reruns by run number, not by name", () => {
    const d = folder(["2026-12-09.md", "2026-12-09-2.md", "2026-12-09-10.md", "2026-12-08.md", "notes.txt"]);
    expect(listDigests(d).map((x) => x.file)).toEqual(["2026-12-08.md", "2026-12-09.md", "2026-12-09-2.md", "2026-12-09-10.md"]);
    expect(latestDigest(d)?.file).toBe("2026-12-09-10.md");
  });

  it("finds the newest digest for one date, and nothing for a missing date or folder", () => {
    const d = folder(["2026-12-08.md", "2026-12-08-2.md", "2026-12-09.md"]);
    expect(latestDigest(d, "2026-12-08")?.file).toBe("2026-12-08-2.md");
    expect(latestDigest(d, "2026-12-07")).toBeUndefined();
    expect(latestDigest(join(d, "missing"))).toBeUndefined();
  });
});
