import { describe, expect, it } from "vitest";
import { COMMANDS } from "../../src/commands/index.ts";
import { ConfigError } from "../../src/config/load.ts";
import { VERSION } from "../../src/version.ts";
import { harness } from "./helpers.ts";

describe("scout entry point", () => {
  it("prints the version", async () => {
    const h = harness();
    expect(await h.run(["--version"])).toBe(0);
    expect(h.stdout()).toBe(`${VERSION}\n`);
  });

  it("prints help listing every command", async () => {
    const h = harness();
    expect(await h.run(["--help"])).toBe(0);
    for (const c of COMMANDS) expect(h.stdout()).toContain(c.name);
    expect(h.stdout()).toContain("never sends or submits anything");
  });

  it("shows help on stderr and exits 2 with no arguments", async () => {
    const h = harness();
    expect(await h.run([])).toBe(2);
    expect(h.stderr()).toContain("Usage: scout <command>");
    expect(h.stdout()).toBe("");
  });

  it("rejects an unknown command with exit 2", async () => {
    const h = harness();
    expect(await h.run(["frobnicate"])).toBe(2);
    expect(h.stderr()).toContain('unknown command "frobnicate"');
  });

  it.each(COMMANDS.map((c) => c.name))("%s --help exits 0 and prints usage without touching anything", async (name) => {
    const h = harness();
    expect(await h.run([name, "--help"])).toBe(0);
    expect(h.stdout()).toContain(`Usage: scout ${name}`);
    expect(h.stderr()).toBe("");
  });

  it("maps an unknown flag to a usage error", async () => {
    const h = harness();
    expect(await h.run(["validate", "--bogus"])).toBe(2);
    expect(h.stderr()).toContain("--bogus");
  });

  it("maps a ConfigError to exit 2 and any other error to exit 1", async () => {
    const h = harness();
    const bad = () => {
      throw new ConfigError("jobs.yml is not a valid scout pipeline");
    };
    expect(await h.run(["validate", "x.yml"], { loadPipeline: bad })).toBe(2);
    expect(h.stderr()).toContain("not a valid scout pipeline");

    const h2 = harness();
    const boom = () => {
      throw new Error("disk on fire");
    };
    expect(await h2.run(["validate", "x.yml"], { loadPipeline: boom })).toBe(1);
    expect(h2.stderr()).toContain("disk on fire");
  });
});
