#!/usr/bin/env node
// Fails if any tracked file contains a term from your private denylist (your email, phone number,
// companies you have applied to). The list itself never goes in the repository: it comes from the
// SCOUT_DENYLIST environment variable (one term per line; in CI, a repository secret) or from a
// git-ignored .denylist file. Matches are reported by file, line and entry number only, so the
// terms never appear in public CI logs.
//
//   node scripts/check-denylist.ts            skip (exit 0) when no list is configured
//   node scripts/check-denylist.ts --require  fail (exit 2) when no list is configured

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

export function parseTerms(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.toLowerCase());
}

/** Lowercases and folds runs of whitespace so "Alex  Example" still matches "alex example". */
const fold = (s: string): string => s.toLowerCase().replace(/\s+/g, " ");

export interface Hit {
  file: string;
  line: number;
  entry: number;
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whole-term matching: "sam sample" must not match inside "sam samplewood". */
export function scan(files: { path: string; text: string }[], terms: string[]): Hit[] {
  const patterns = terms.map((t) => (t ? new RegExp(`(?<![a-z0-9])${escape(fold(t))}(?![a-z0-9])`) : null));
  const hits: Hit[] = [];
  for (const f of files) {
    const lines = f.text.split("\n");
    lines.forEach((l, i) => {
      const fl = fold(l);
      patterns.forEach((re, k) => {
        if (re?.test(fl)) hits.push({ file: f.path, line: i + 1, entry: k + 1 });
      });
    });
  }
  return hits;
}

function main(): number {
  const require = process.argv.includes("--require");
  const source = process.env.SCOUT_DENYLIST?.trim()
    ? process.env.SCOUT_DENYLIST
    : existsSync(".denylist")
      ? readFileSync(".denylist", "utf8")
      : "";
  const terms = parseTerms(source ?? "");
  if (terms.length === 0) {
    console.log(require ? "denylist: no terms configured (set SCOUT_DENYLIST)" : "denylist: skipped, no terms configured");
    return require ? 2 : 0;
  }
  const paths = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
  const files = paths
    .filter((p) => existsSync(p))
    .map((p) => ({ path: p, buf: readFileSync(p) }))
    .filter((f) => !f.buf.subarray(0, 8000).includes(0))
    .map((f) => ({ path: f.path, text: f.buf.toString("utf8") }));
  const hits = scan(files, terms);
  if (hits.length === 0) {
    console.log(`denylist: ${terms.length} terms checked against ${files.length} tracked files, no matches`);
    return 0;
  }
  for (const h of hits) console.log(`${h.file}:${h.line}: matches denylist entry ${h.entry}`);
  console.log(`denylist: ${hits.length} match(es). Remove them before pushing.`);
  return 1;
}

if (process.argv[1]?.endsWith("check-denylist.ts")) process.exitCode = main();
