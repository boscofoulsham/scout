import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { exitQuietlyOnEpipe } from "../../src/cli.ts";
import { FIXTURE_PIPELINE } from "./helpers.ts";

const CLI = new URL("../../src/cli.ts", import.meta.url).pathname;

describe("a closed pipe", () => {
  it("does not crash scout when its output is piped to head -1", () => {
    // validate prints more than one write, so head has gone by the second one. pipefail reports scout's own status.
    const r = spawnSync("bash", ["-c", `set -o pipefail; node "${CLI}" validate "${FIXTURE_PIPELINE}" | head -1`], { encoding: "utf8" });
    expect(r.stdout).toContain("is valid.");
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  it("exits 0 on EPIPE and rethrows every other stream error", () => {
    const stream = new EventEmitter() as unknown as NodeJS.WriteStream;
    const codes: number[] = [];
    exitQuietlyOnEpipe(stream, (c) => void codes.push(c));
    stream.emit("error", Object.assign(new Error("write EPIPE"), { code: "EPIPE" }));
    expect(codes).toEqual([0]);
    expect(() => stream.emit("error", Object.assign(new Error("disk full"), { code: "ENOSPC" }))).toThrow("disk full");
    expect(codes).toEqual([0]);
  });
});
