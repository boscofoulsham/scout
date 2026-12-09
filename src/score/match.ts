// Phrase and regex matching for conditions. Patterns come from pipeline config, are compiled once
// and cached by their source string. Lead text is untrusted, so phrases are always escaped.

import { escapeRegExp } from "../util/text.ts";

/** Patterns live as long as the process; a config has a bounded number, but cap it anyway. */
const MAX_CACHED = 2000;
const phraseCache = new Map<string, RegExp>();
const regexCache = new Map<string, RegExp>();

function remember(cache: Map<string, RegExp>, key: string, make: () => RegExp): RegExp {
  const hit = cache.get(key);
  if (hit) return hit;
  if (cache.size >= MAX_CACHED) cache.clear();
  const re = make();
  cache.set(key, re);
  return re;
}

/**
 * Whole-word, case-insensitive pattern for a phrase. "Word" means letters and digits, so "ml" does
 * not match inside "html" and "intern" does not match "internal", while "c++" and "node.js" match
 * as written. Spaces and hyphens inside a phrase match any run of spaces or hyphens, so
 * "remote first" finds "remote-first" and "product analyst" finds "Product\nAnalyst".
 */
export function phrasePattern(phrase: string): RegExp {
  return remember(phraseCache, phrase, () => {
    const words = phrase.split(/[\s\-‐–]+/).filter(Boolean);
    if (words.length === 0) return /(?!)/;
    const body = words.map(escapeRegExp).join(String.raw`[\s\-‐–]+`);
    return new RegExp(String.raw`(?<![\p{L}\p{N}])${body}(?![\p{L}\p{N}])`, "iu");
  });
}

/** Case-insensitive pattern from config. The schema has already checked that it compiles. */
export function compileRegex(source: string): RegExp {
  return remember(regexCache, source, () => new RegExp(source, "i"));
}

/** The text that matched the phrase, or null. */
export function findPhrase(text: string, phrase: string): string | null {
  return phrasePattern(phrase).exec(text)?.[0] ?? null;
}
