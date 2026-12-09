import { describe, expect, it } from "vitest";
import { applyUnifiedDiff, PatchError } from "../../src/commands/patch.ts";

const original = ["a: 1", "b: 2", "c: 3", "d: 4", "e: 5", "f: 6", ""].join("\n");

describe("applyUnifiedDiff", () => {
  it("applies a replacement hunk", () => {
    const diff = ["--- a/p.yml", "+++ b/p.yml", "@@ -2,3 +2,3 @@", " b: 2", "-c: 3", "+c: 30", " d: 4", ""].join("\n");
    expect(applyUnifiedDiff(original, diff)).toBe(["a: 1", "b: 2", "c: 30", "d: 4", "e: 5", "f: 6", ""].join("\n"));
  });

  it("applies an insertion and several hunks in order", () => {
    const diff = ["--- a", "+++ b", "@@ -1,2 +1,3 @@", " a: 1", "+a2: 1.5", " b: 2", "@@ -5,2 +6,1 @@", "-e: 5", " f: 6", ""].join("\n");
    expect(applyUnifiedDiff(original, diff)).toBe(["a: 1", "a2: 1.5", "b: 2", "c: 3", "d: 4", "f: 6", ""].join("\n"));
  });

  it("appends after the last line when a hunk has no old lines", () => {
    const diff = "@@ -6,0 +7,1 @@\n+g: 7\n";
    expect(applyUnifiedDiff(original, diff)).toBe(["a: 1", "b: 2", "c: 3", "d: 4", "e: 5", "f: 6", "g: 7", ""].join("\n"));
  });

  it("ignores a no-newline marker", () => {
    const diff = "@@ -1,1 +1,1 @@\n-a: 1\n+a: 9\n\\ No newline at end of file\n";
    expect(applyUnifiedDiff(original, diff).startsWith("a: 9\nb: 2")).toBe(true);
  });

  it("refuses when a context or removed line differs from the file", () => {
    expect(() => applyUnifiedDiff(original, "@@ -2,1 +2,1 @@\n-b: 999\n+b: 3\n")).toThrow(PatchError);
    expect(() => applyUnifiedDiff(original, "@@ -2,2 +2,2 @@\n b: 2\n-x: 0\n+x: 1\n")).toThrow(/no longer matches the diff at line 3/);
  });

  it("refuses a diff with no hunks, one that is cut short, and overlapping hunks", () => {
    expect(() => applyUnifiedDiff(original, "nothing here")).toThrow(/no hunks/);
    expect(() => applyUnifiedDiff(original, "@@ -1,3 +1,3 @@\n a: 1\n")).toThrow(/ended inside a hunk/);
    expect(() => applyUnifiedDiff(original, "@@ -3,1 +3,1 @@\n-c: 3\n+c: 4\n@@ -2,1 +2,1 @@\n-b: 2\n+b: 3\n")).toThrow(/out of order/);
  });
});
