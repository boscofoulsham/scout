import { describe, expect, it } from "vitest";
import { parseTerms, scan } from "../../scripts/check-denylist.ts";

describe("denylist", () => {
  it("ignores comments and blank lines and lowercases terms", () => {
    expect(parseTerms("# note\n\nAlex@Example.com\r\n  Fernhollow  \n")).toEqual(["alex@example.com", "fernhollow"]);
  });

  it("reports file, line and entry number without the term", () => {
    const hits = scan(
      [
        { path: "a.md", text: "hello\nwrite to ALEX@example.com\n" },
        { path: "b.md", text: "nothing here" },
      ],
      ["alex@example.com", "nope"],
    );
    expect(hits).toEqual([{ file: "a.md", line: 2, entry: 1 }]);
  });

  it("matches whole terms only", () => {
    expect(scan([{ path: "d.md", text: "sam samplewood and sam sample" }], ["sam sample"])).toHaveLength(1);
    expect(scan([{ path: "e.md", text: "sam samplewood" }], ["sam sample"])).toHaveLength(0);
  });

  it("matches across folded whitespace", () => {
    expect(scan([{ path: "c.md", text: "Kestrel   Health" }], ["kestrel health"])).toHaveLength(1);
  });
});
