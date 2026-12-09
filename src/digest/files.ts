// Finding digest files. A second run on the same day writes YYYY-MM-DD-2.md, a third -3.md, so
// "latest" means the newest date and, within it, the highest run number (plain names sort wrongly).

import { existsSync, readdirSync } from "node:fs";

const DIGEST_FILE = /^(\d{4}-\d{2}-\d{2})(?:-(\d{1,4}))?\.md$/;

export interface DigestFile {
  file: string;
  date: string;
  /** 1 for YYYY-MM-DD.md, 2 for YYYY-MM-DD-2.md, and so on. */
  run: number;
}

/** Digest files in dir, oldest first. Other files are ignored. */
export function listDigests(dir: string): DigestFile[] {
  if (!existsSync(dir)) return [];
  const found: DigestFile[] = [];
  for (const file of readdirSync(dir)) {
    const m = DIGEST_FILE.exec(file);
    if (m?.[1]) found.push({ file, date: m[1], run: m[2] ? Number(m[2]) : 1 });
  }
  return found.sort((a, b) => a.date.localeCompare(b.date) || a.run - b.run);
}

/** The newest digest overall, or the newest for one date. */
export function latestDigest(dir: string, date?: string): DigestFile | undefined {
  const all = listDigests(dir).filter((d) => date === undefined || d.date === date);
  return all.at(-1);
}
