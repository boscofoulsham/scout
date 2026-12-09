#!/usr/bin/env node
// scout command line. Runs under Node >= 22.18 with native type stripping.
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { ConfigError } from "./config/load.ts";
import { COMMANDS } from "./commands/index.ts";
import { EXIT_FAIL, EXIT_OK, EXIT_USAGE, UsageError, defaultDeps, type CliDeps, type CliIo } from "./commands/shared.ts";
import { VERSION } from "./version.ts";

export type { CliIo } from "./commands/shared.ts";

function helpText(): string {
  const width = Math.max(...COMMANDS.map((c) => c.name.length));
  const rows = COMMANDS.map((c) => `  ${c.name.padEnd(width)}  ${c.summary}`).join("\n");
  return `scout: a pipeline agent for job searches, sales, fundraising and partnerships.
It watches sources, scores what it finds, drafts notes and writes one digest a day.
It never sends or submits anything.

Usage: scout <command> [options]

Commands:
${rows}

Run "scout <command> --help" for a command's options.
Exit codes: 0 done, 1 something failed, 2 bad arguments or an invalid pipeline file.
`;
}

/** Exit codes: 0 ok, 1 a check or run failed, 2 usage or config error. */
export async function main(argv: string[], io: CliIo, overrides: Partial<CliDeps> = {}): Promise<number> {
  const [first, ...rest] = argv;
  if (first === undefined) {
    io.stderr(helpText());
    return EXIT_USAGE;
  }
  if (first === "--help" || first === "-h" || first === "help") {
    io.stdout(helpText());
    return EXIT_OK;
  }
  if (first === "--version" || first === "-v") {
    io.stdout(`${VERSION}\n`);
    return EXIT_OK;
  }
  const command = COMMANDS.find((c) => c.name === first);
  if (!command) {
    io.stderr(`scout: unknown command "${first}"\n\n${helpText()}`);
    return EXIT_USAGE;
  }
  try {
    return await command.run(rest, { io, deps: { ...defaultDeps(), ...overrides } });
  } catch (e) {
    if (e instanceof UsageError) {
      io.stderr(`scout ${command.name}: ${e.message}\nRun "scout ${command.name} --help" for usage.\n`);
      return EXIT_USAGE;
    }
    if (e instanceof ConfigError) {
      io.stderr(`scout: ${e.message}\n`);
      return EXIT_USAGE;
    }
    io.stderr(`scout: ${e instanceof Error ? e.message : String(e)}\n`);
    return EXIT_FAIL;
  }
}

/**
 * `scout ... | head -1` closes the pipe while we are still writing. That is the reader's choice, not a
 * failure, so exit quietly with 0 instead of printing an unhandled EPIPE stack trace. Other errors still throw.
 */
export function exitQuietlyOnEpipe(stream: NodeJS.WriteStream, exit: (code: number) => void = process.exit): void {
  stream.on("error", (e: NodeJS.ErrnoException) => {
    if (e.code === "EPIPE") exit(0);
    else throw e;
  });
}

// Run only when started as a program (also through the npm bin symlink), not when imported by tests.
const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(realpathSync(entry)).href) {
  exitQuietlyOnEpipe(process.stdout);
  exitQuietlyOnEpipe(process.stderr);
  process.exitCode = await main(process.argv.slice(2), {
    stdout: (text) => void process.stdout.write(text),
    stderr: (text) => void process.stderr.write(text),
    env: process.env,
    cwd: process.cwd(),
  });
}
