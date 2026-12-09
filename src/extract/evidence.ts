// Evidence and context helpers shared by the field extractors.
// Every snippet is a verbatim slice of the input, so a reviewer can search for it in the posting.

import type { Evidence } from "../types.ts";

export const MAX_EVIDENCE = 200;

export function none<T>(): Evidence<T> {
  return { value: null, evidence: null };
}

export function found<T>(value: T, evidence: string): Evidence<T> {
  return { value, evidence };
}

const SENTENCE_END = /[.!?;](?=\s)/g;

/**
 * The shortest readable verbatim context for text[start, end): the whole line when it fits in
 * 200 characters, else the sentence, else a window centred on the match and cut on spaces.
 */
export function snippet(text: string, start: number, end: number): string {
  if (end - start >= MAX_EVIDENCE) return text.slice(start, start + MAX_EVIDENCE).trim();
  const lineStart = start === 0 ? 0 : text.lastIndexOf("\n", start - 1) + 1;
  const nl = text.indexOf("\n", end);
  const lineEnd = nl === -1 ? text.length : nl;
  const line = text.slice(lineStart, lineEnd).trim();
  if (line.length <= MAX_EVIDENCE) return line;

  let sentStart = lineStart;
  let sentEnd = lineEnd;
  for (const m of text.slice(lineStart, lineEnd).matchAll(SENTENCE_END)) {
    const at = lineStart + m.index;
    if (at < start) sentStart = at + 1;
    else if (at >= end - 1) {
      sentEnd = at + 1;
      break;
    }
  }
  const sentence = text.slice(sentStart, sentEnd).trim();
  if (sentence.length <= MAX_EVIDENCE) return sentence;

  const spare = MAX_EVIDENCE - (end - start);
  let left = Math.max(sentStart, start - Math.floor(spare / 2));
  const right = Math.min(sentEnd, left + MAX_EVIDENCE);
  left = Math.max(sentStart, right - MAX_EVIDENCE);
  let from = left;
  if (from > sentStart && !/\s/.test(text[from - 1] ?? "")) {
    const sp = text.slice(from, start).search(/\s/);
    if (sp !== -1) from += sp + 1;
  }
  let to = right;
  if (to < sentEnd && !/\s/.test(text[to] ?? "")) {
    const sp = text.slice(end, to).lastIndexOf(" ");
    if (sp !== -1) to = end + sp;
  }
  return text.slice(from, to).trim();
}

/** A sentence end, except the full stop of "c." or "approx." ("c. £50k", "approx. 3 years"). */
const BEFORE_BREAK = /(?<!\b(?:c|ca|approx|circa|est))\.(?=\s)|[!?;](?=\s)|\n/gi;

/** Text before idx on the same line and in the same sentence, at most max characters. */
export function before(text: string, idx: number, max = 60): string {
  const s = text.slice(Math.max(0, idx - max), idx);
  let cut = 0;
  for (const m of s.matchAll(BEFORE_BREAK)) cut = m.index + 1;
  return s.slice(cut);
}

/** Text after idx on the same line and in the same sentence, at most max characters. */
export function after(text: string, idx: number, max = 60): string {
  const s = text.slice(idx, idx + max);
  const m = /[.!?;](?=\s|$)|\n/.exec(s);
  return m ? s.slice(0, m.index) : s;
}

/** One match of a global regex with its absolute position. */
export interface Hit {
  start: number;
  end: number;
  groups: Record<string, string | undefined>;
  text: string;
}

export function hits(re: RegExp, text: string): Hit[] {
  const out: Hit[] = [];
  for (const m of text.matchAll(re)) {
    out.push({ start: m.index, end: m.index + m[0].length, groups: m.groups ?? {}, text: m[0] });
  }
  return out;
}
