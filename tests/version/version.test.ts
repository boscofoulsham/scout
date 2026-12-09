// The version is written in four places; a release that bumps one and not the others ships a
// workflow pinned to the wrong tag.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { VERSION } from "../../src/version.ts";

const ROOT = join(import.meta.dirname, "..", "..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

describe("VERSION", () => {
  it("matches package.json", () => {
    expect(VERSION).toBe((JSON.parse(read("package.json")) as { version: string }).version);
  });

  it.each(["src/commands/templates/workflow.yml", "examples/schedule/github-actions.yml"])("is the tag %s pins the scout action to", (path) => {
    const pins = [...read(path).matchAll(/uses:\s*[\w.-]+\/scout@(\S+)/g)].map((m) => m[1]);
    expect(pins.length).toBeGreaterThan(0);
    for (const pin of pins) expect(pin).toBe(`v${VERSION}`);
  });
});
