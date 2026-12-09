#!/usr/bin/env node
// STUB owned by builder "cli". scout command line. Runs under Node >= 22.18 with native type stripping.

export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  env: Record<string, string | undefined>;
  cwd: string;
}

/** Exit codes: 0 ok, 1 a check or run failed, 2 usage or config error. */
export async function main(_argv: string[], _io: CliIo): Promise<number> {
  throw new Error("not implemented yet");
}
