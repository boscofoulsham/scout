// File helpers for the store: atomic writes, JSON with a stable key order, and pipeline name checks.
import { existsSync, linkSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

let tempCounter = 0;

function tempPathFor(path: string): string {
  tempCounter += 1;
  return join(dirname(path), `.${basename(path)}.${process.pid}.${tempCounter}.tmp`);
}

/** Writes to a temp file in the same folder, then renames, so a crash never leaves a half-written file. */
export function writeFileAtomic(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = tempPathFor(path);
  try {
    writeFileSync(tmp, content, "utf8");
    renameSync(tmp, path);
  } catch (err) {
    rmQuiet(tmp);
    throw err;
  }
}

/** Like writeFileAtomic but never replaces an existing file. Returns false when the target already exists. */
export function writeFileAtomicIfAbsent(path: string, content: string): boolean {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = tempPathFor(path);
  try {
    writeFileSync(tmp, content, "utf8");
    // link() fails with EEXIST instead of overwriting, which rename() would do.
    linkSync(tmp, path);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw err;
  } finally {
    rmQuiet(tmp);
  }
}

function rmQuiet(path: string): void {
  try {
    unlinkSync(path);
  } catch {
    // Already gone, which is fine.
  }
}

/** Pretty JSON with keys sorted at every level, so diffs only show real changes. */
export function stableJson(value: unknown): string {
  return `${JSON.stringify(sortKeys(value), null, 2)}\n`;
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) out[key] = sortKeys((value as Record<string, unknown>)[key]);
    return out;
  }
  return value;
}

/** Reads a file as text, or null when it does not exist. */
export function readTextIfExists(path: string): string | null {
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

/** Reads and parses a JSON state file. Missing gives null; unreadable JSON throws an error naming the file. */
export function readJsonIfExists(path: string): unknown {
  const text = readTextIfExists(path);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`State file ${path} is not valid JSON (${(err as Error).message}). Fix or remove it; scout will not overwrite it.`, { cause: err });
  }
}

const PIPELINE_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Pipeline names become folder names, so only lowercase letters, digits and hyphens are allowed. */
export function assertPipelineName(name: string): void {
  if (typeof name !== "string" || !PIPELINE_NAME.test(name)) {
    throw new Error(`Invalid pipeline name "${String(name).slice(0, 40)}": use lowercase letters, digits and hyphens only.`);
  }
}
