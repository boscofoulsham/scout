import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MAX_IMPORT_ROWS, parseCsv, readImport, type ImportMapping } from "../../src/sources/import/index.ts";

const dir = fileURLToPath(new URL("../fixtures/import/", import.meta.url));
const AT = "2026-12-09T08:00:00.000Z";

describe("parseCsv", () => {
  it.each([
    ["simple rows", "a,b\n1,2\n", [["a", "b"], ["1", "2"]]],
    ["no trailing newline", "a,b\n1,2", [["a", "b"], ["1", "2"]]],
    ["CRLF", "a,b\r\n1,2\r\n", [["a", "b"], ["1", "2"]]],
    ["lone CR", "a,b\r1,2\r", [["a", "b"], ["1", "2"]]],
    ["quoted comma", 'a,"b,c",d\n', [["a", "b,c", "d"]]],
    ["escaped quotes", '"say ""hi""",x\n', [['say "hi"', "x"]]],
    ["embedded newline", 'a,"line1\nline2",c\n', [["a", "line1\nline2", "c"]]],
    ["embedded CRLF", 'a,"l1\r\nl2"\r\n', [["a", "l1\r\nl2"]]],
    ["empty fields", "a,,c\n,,\n", [["a", "", "c"], ["", "", ""]]],
    ["trailing empty field", "a,b,\n", [["a", "b", ""]]],
    ["BOM", "﻿a,b\n1,2\n", [["a", "b"], ["1", "2"]]],
    ["blank lines are skipped", "a\n\n\nb\n", [["a"], ["b"]]],
    ["quoted empty field", 'a,"",c\n', [["a", "", "c"]]],
    ["quote inside an unquoted field is literal", 'ab"c,d\n', [['ab"c', "d"]]],
    ["quoted field followed by text", '"ab"c,d\n', [["abc", "d"]]],
    ["unterminated quote runs to the end", 'a,"b\nc', [["a", "b\nc"]]],
    ["empty input", "", []],
    ["only a newline", "\n", []],
    ["unicode", "£,€\nnaïve,日本\n", [["£", "€"], ["naïve", "日本"]]],
    ["spaces are kept", " a , b \n", [[" a ", " b "]]],
  ])("%s", (_name, text, rows) => {
    expect(parseCsv(text)).toEqual(rows);
  });
});

const csvCfg = (over: Partial<Parameters<typeof readImport>[0]> = {}): Parameters<typeof readImport>[0] => ({
  id: "my-csv",
  type: "csv",
  path: "jobs.csv",
  mapping: { title: "Role", company: "Organisation", url: "Link", location: "City", description: "About", postedAt: "Posted", externalId: "Ref", companyDomain: "Site" },
  ...over,
});

describe("readImport: CSV", () => {
  const r = readImport(csvCfg(), dir, AT);

  it("maps good rows, including BOM, CRLF, quotes and embedded newlines", () => {
    expect(r.signals).toEqual([]);
    expect(r.items.map((i) => i.title)).toEqual(['Product Analyst', 'Data "Wizard" Engineer', "Growth Associate", "Chief of Staff"]);
    expect(r.items[0]).toEqual({
      sourceId: "my-csv",
      sourceType: "csv",
      externalId: "K-1",
      url: "https://kestrelhealth.example/jobs/1",
      title: "Product Analyst",
      company: "Kestrel Health",
      companyDomain: "kestrelhealth.example",
      location: "London",
      description: "Own the clinic metrics,\nwork with clinicians & engineers",
      postedAt: "2026-12-01T00:00:00.000Z",
      fetchedAt: AT,
    });
    expect(r.items[1]).toMatchObject({ location: "Leeds, UK", companyDomain: "larkspurlabs.example", postedAt: "2026-12-08T00:00:00.000Z" });
  });

  it("turns bad rows into warnings that name the spreadsheet row", () => {
    expect(r.warnings).toEqual([
      "my-csv: row 4: missing title",
      "my-csv: row 5: missing company",
      'my-csv: row 6: url "not a link" is not an http(s) link',
      'my-csv: row 7: date "not a date" not understood, left blank',
    ]);
  });

  it("keeps a row whose date is unreadable, without a postedAt", () => {
    const growth = r.items.find((i) => i.title === "Growth Associate");
    expect(growth).toBeDefined();
    expect(growth).not.toHaveProperty("postedAt");
    expect(growth).not.toHaveProperty("companyDomain");
  });

  it("warns once when a mapped column is not in the header, and still imports", () => {
    const got = readImport(csvCfg({ mapping: { ...csvCfg().mapping, location: "Town" } }), dir, AT);
    expect(got.warnings[0]).toBe("my-csv: column(s) not found in the header: Town");
    expect(got.items).toHaveLength(4);
  });

  it("imports nothing when a required column is missing", () => {
    const got = readImport(csvCfg({ mapping: { ...csvCfg().mapping, title: "Position" } }), dir, AT);
    expect(got.items).toEqual([]);
    expect(got.warnings).toEqual(["my-csv: column(s) not found in the header: Position"]);
  });
});

describe("readImport: JSON", () => {
  const mapping: ImportMapping = { title: "role", company: "org", url: "link", location: "where", description: "text", postedAt: "date", externalId: "id" };
  const cfg = (path: string) => ({ id: "my-json", type: "json" as const, path, mapping });

  it("reads {items:[...]}, converts numbers to text and reports bad items by number", () => {
    const r = readImport(cfg("jobs.json"), dir, AT);
    expect(r.items).toHaveLength(2);
    expect(r.items[0]).toMatchObject({ sourceType: "json", externalId: "1001", description: "Metrics.", postedAt: "2026-12-01T09:00:00.000Z", location: "London" });
    expect(r.warnings).toEqual([
      "my-json: item 3: missing company",
      "my-json: item 4: missing title, company, url",
      'my-json: item 5: url "javascript:alert(1)" is not an http(s) link',
    ]);
  });

  it("reads a top-level array", () => {
    const r = readImport(cfg("jobs-array.json"), dir, AT);
    expect(r.items).toHaveLength(1);
    expect(r.warnings).toEqual([]);
  });

  it("warns on JSON that is the wrong shape or not JSON", () => {
    const tmp = mkdtempSync(join(tmpdir(), "scout-import-"));
    writeFileSync(join(tmp, "obj.json"), '{"rows": []}');
    writeFileSync(join(tmp, "bad.json"), "{nope");
    expect(readImport(cfg("obj.json"), tmp, AT).warnings[0]).toContain("array of objects");
    expect(readImport(cfg("bad.json"), tmp, AT).warnings[0]).toContain("not valid JSON");
  });
});

describe("readImport: paths and limits", () => {
  it("refuses paths that escape the base directory", () => {
    for (const path of ["../jobs.csv", "../../etc/passwd", "sub/../../jobs.csv", "/etc/passwd"]) {
      const r = readImport(csvCfg({ path }), dir, AT);
      expect(r.items).toEqual([]);
      expect(r.warnings[0]).toMatch(/outside the pipeline folder/);
    }
  });

  it("refuses a symlink that points outside the base directory", () => {
    const base = mkdtempSync(join(tmpdir(), "scout-base-"));
    const outside = mkdtempSync(join(tmpdir(), "scout-outside-"));
    writeFileSync(join(outside, "secret.csv"), "Role,Organisation,Link\nA,B,https://b.example/1\n");
    symlinkSync(join(outside, "secret.csv"), join(base, "link.csv"));
    const r = readImport(csvCfg({ path: "link.csv" }), base, AT);
    expect(r.items).toEqual([]);
    expect(r.warnings[0]).toMatch(/outside the pipeline folder/);
  });

  it("reads files in subfolders", () => {
    const base = mkdtempSync(join(tmpdir(), "scout-base-"));
    mkdirSync(join(base, "data"));
    writeFileSync(join(base, "data", "x.csv"), "Role,Organisation,Link\nA,B,https://b.example/1\n");
    expect(readImport(csvCfg({ path: "data/x.csv" }), base, AT).items).toHaveLength(1);
  });

  it("warns about a missing file", () => {
    const r = readImport(csvCfg({ path: "nope.csv" }), dir, AT);
    expect(r.items).toEqual([]);
    expect(r.warnings[0]).toMatch(/cannot read "nope.csv": ENOENT/);
  });

  it("warns about an empty file", () => {
    const base = mkdtempSync(join(tmpdir(), "scout-base-"));
    writeFileSync(join(base, "e.csv"), "");
    expect(readImport(csvCfg({ path: "e.csv" }), base, AT).warnings).toEqual(["my-csv: file is empty"]);
  });

  it("caps rows at 10,000 and says so", () => {
    const base = mkdtempSync(join(tmpdir(), "scout-base-"));
    const rows = Array.from({ length: MAX_IMPORT_ROWS + 5 }, (_, i) => `Role ${i},Co,https://co.example/${i}`);
    writeFileSync(join(base, "big.csv"), ["Role,Organisation,Link", ...rows].join("\n"));
    const mapping = { title: "Role", company: "Organisation", url: "Link" };
    const r = readImport(csvCfg({ path: "big.csv", mapping }), base, AT);
    expect(r.items).toHaveLength(MAX_IMPORT_ROWS);
    expect(r.warnings).toEqual([`my-csv: ${MAX_IMPORT_ROWS + 5} rows found, only the first ${MAX_IMPORT_ROWS} are read`]);
  });
});
