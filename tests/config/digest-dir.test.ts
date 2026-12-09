import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { PipelineSchema } from "../../src/config/schema.ts";

const base = parse(readFileSync(new URL("../fixtures/cli/minimal.yml", import.meta.url), "utf8")) as Record<string, unknown>;
const withDir = (dir: unknown) => PipelineSchema.safeParse({ ...base, digest: { dir } });

describe("digest.dir validation", () => {
  it("defaults to digests", () => {
    expect(PipelineSchema.parse(base).digest.dir).toBe("digests");
  });

  it.each(["daily", "reports/daily", "my_digests-2"])("accepts %s", (dir) => {
    expect(withDir(dir).success).toBe(true);
  });

  it.each(["../../../elsewhere", "..", "a/../b", "/etc", "a\\b", "a//b", "a/", "", "has space", "x".repeat(65)])(
    "rejects %j",
    (dir) => {
      expect(withDir(dir).success).toBe(false);
    },
  );

  it("explains what is allowed", () => {
    const result = withDir("../../../elsewhere");
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toMatch(/relative folder name.*no "\.\.", leading "\/" or backslash/);
    expect(result.error?.issues[0]?.path).toEqual(["digest", "dir"]);
  });
});
