// scout digest: print the latest digest file, or the one for a given day.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { COMMON_OPTIONS, EXIT_FAIL, EXIT_OK, UsageError, err, openSession, parseFlags, type Command } from "./shared.ts";

export const DIGEST_HELP = `Usage: scout digest <pipeline.yml> [options]

Print the latest digest, or the one for a given day.

Options:
  --state <dir>   State folder (default .scout)
  --date <date>   Day to print, as YYYY-MM-DD (default: the latest digest)
  --help          Show this help
`;

export const digestCommand: Command = async (args, ctx) => {
  const { io } = ctx;
  const { values, positionals } = parseFlags(args, { ...COMMON_OPTIONS, state: { type: "string" }, date: { type: "string" } });
  if (values.help) {
    io.stdout(DIGEST_HELP);
    return EXIT_OK;
  }
  if (positionals.length !== 1) throw new UsageError("needs exactly one pipeline file");
  if (values.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(values.date)) {
    throw new UsageError(`--date needs YYYY-MM-DD, got "${values.date}"`);
  }
  const { loaded, store } = openSession(ctx, positionals[0], values.state);
  const folder = join(store.dir(loaded.pipeline.name), loaded.pipeline.digest.dir);
  const days = existsSync(folder) ? readdirSync(folder).filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort() : [];
  const wanted = values.date ? `${values.date}.md` : days.at(-1);
  if (!wanted || !days.includes(wanted)) {
    err(io, values.date ? `no digest for ${values.date} in ${folder}` : `no digests yet in ${folder}; run "scout run" first`);
    return EXIT_FAIL;
  }
  io.stdout(readFileSync(join(folder, wanted), "utf8"));
  return EXIT_OK;
};
