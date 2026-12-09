// scout init: write a starter pipeline, a GitHub Actions workflow and a .gitignore. Never overwrites a file.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { COMMON_OPTIONS, EXIT_OK, UsageError, out, parseFlags, type Command, type CliIo } from "./shared.ts";

export const INIT_KINDS = ["jobs", "sales-prospects", "fundraising", "partnerships"] as const;
export type InitKind = (typeof INIT_KINDS)[number];

export const INIT_HELP = `Usage: scout init [dir] [--kind jobs|sales-prospects|fundraising|partnerships]

Write a commented starter pipeline (pipelines/<kind>.yml) with two example leads next to it
(pipelines/inbox.csv), a GitHub Actions workflow (.github/workflows/scout.yml) and a .gitignore.
The first "scout run" reads the example leads, so it works offline. Existing files are never overwritten.

Options:
  --kind <kind>   What the pipeline tracks (default jobs)
  --help          Show this help
`;

const GITIGNORE_LINES = [
  "# scout: local runs write here. The state/ folder that the GitHub Actions workflow commits is deliberate.",
  "# Secrets (API keys, webhook URLs) belong in repository secrets or the environment, never in files.",
  ".scout/",
  "*.log",
];

/** Reads a bundled template. They are plain files next to this one so they can be read and edited as YAML. */
export function readTemplate(name: string): string {
  return readFileSync(new URL(`./templates/${name}`, import.meta.url), "utf8");
}

export function pipelineTemplate(kind: InitKind): string {
  return readTemplate(`${kind}.yml`);
}

/** Two fictional example leads the starter pipeline reads through its csv source, so a first run needs no network. */
export function inboxTemplate(kind: InitKind): string {
  return readTemplate(`${kind}-inbox.csv`);
}

/** The workflow points at the pipeline file init writes. The jobs one is the same text as examples/schedule/github-actions.yml. */
export function workflowTemplate(kind: InitKind): string {
  return readTemplate("workflow.yml").replace("pipelines/jobs.yml", `pipelines/${kind}.yml`);
}

function writeNew(io: CliIo, file: string, text: string): void {
  const shown = relative(io.cwd, file) || file;
  if (existsSync(file)) {
    out(io, `skipped ${shown} (already exists)`);
    return;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  out(io, `wrote ${shown}`);
}

/** Adds only the lines a .gitignore does not already have; never rewrites what is there. */
function ensureGitignore(io: CliIo, file: string): void {
  const shown = relative(io.cwd, file) || file;
  if (!existsSync(file)) {
    writeFileSync(file, `${GITIGNORE_LINES.join("\n")}\n`);
    out(io, `wrote ${shown}`);
    return;
  }
  const existing = readFileSync(file, "utf8");
  const have = new Set(existing.split(/\r?\n/).map((l) => l.trim()));
  const missing = GITIGNORE_LINES.filter((l) => l.startsWith("#") ? false : !have.has(l));
  if (missing.length === 0) {
    out(io, `skipped ${shown} (already has the scout entries)`);
    return;
  }
  const lead = existing.endsWith("\n") || existing === "" ? "" : "\n";
  writeFileSync(file, `${existing}${lead}\n${GITIGNORE_LINES.filter((l) => l.startsWith("#") || missing.includes(l)).join("\n")}\n`);
  out(io, `updated ${shown} (added ${missing.join(", ")})`);
}

export const initCommand: Command = async (args, ctx) => {
  const { io } = ctx;
  const { values, positionals } = parseFlags(args, { ...COMMON_OPTIONS, kind: { type: "string" } });
  if (values.help) {
    io.stdout(INIT_HELP);
    return EXIT_OK;
  }
  if (positionals.length > 1) throw new UsageError("takes at most one folder");
  const kind = values.kind ?? "jobs";
  if (!(INIT_KINDS as readonly string[]).includes(kind)) {
    throw new UsageError(`unknown kind "${kind}"; use one of ${INIT_KINDS.join(", ")}`);
  }
  const root = resolve(io.cwd, positionals[0] ?? ".");
  mkdirSync(root, { recursive: true });

  writeNew(io, join(root, "pipelines", `${kind}.yml`), pipelineTemplate(kind as InitKind));
  writeNew(io, join(root, "pipelines", "inbox.csv"), inboxTemplate(kind as InitKind));
  writeNew(io, join(root, ".github", "workflows", "scout.yml"), workflowTemplate(kind as InitKind));
  ensureGitignore(io, join(root, ".gitignore"));

  out(io);
  out(io, "Next:");
  out(io, `  1. Open pipelines/${kind}.yml: fill in the profile section and edit the lines marked EDIT in criteria.`);
  out(io, `  2. scout validate pipelines/${kind}.yml`);
  out(io, `  3. scout run pipelines/${kind}.yml --state state   (reads the two examples in pipelines/inbox.csv; no network needed)`);
  out(io, "  4. Read the digest it prints, then try scout approve <id> or scout reject <id> on an example.");
  out(io, "  5. Replace inbox.csv with your own list, or uncomment a source in the pipeline, then push to a private GitHub repository to run it on a schedule.");
  return EXIT_OK;
};
