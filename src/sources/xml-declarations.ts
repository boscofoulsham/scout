// Finds DOCTYPE and ENTITY declarations in untrusted XML before it reaches the parser. Entity
// declarations are how XML bombs and external-entity reads work, so callers refuse documents that
// carry them. Comments and CDATA sections are skipped: "<!DOCTYPE html>" inside a CDATA job
// description is text, not a declaration.

export interface MarkupDeclaration {
  kind: "DOCTYPE" | "ENTITY";
  /** Offset of the "<!". */
  at: number;
  /** For a DOCTYPE: it has an internal subset ("[ ... ]"), where entities are declared. */
  internalSubset: boolean;
}

/** Longest DOCTYPE head (name and external id) read; past it the declaration is treated as unsafe. */
const MAX_DOCTYPE_HEAD = 1000;

/**
 * True when the DOCTYPE starting at `at` opens an internal subset before it ends. Quoted text is
 * skipped. A head too long to judge counts as having one, the safe answer, and keeps this bounded.
 */
function hasInternalSubset(xml: string, at: number): boolean {
  let quote = "";
  const stop = Math.min(xml.length, at + MAX_DOCTYPE_HEAD);
  for (let i = at + 9; i < stop; i++) {
    const c = xml[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "[") return true;
    else if (c === ">") return false;
  }
  return true;
}

/** Every DOCTYPE and ENTITY declaration outside comments and CDATA sections, in document order. */
export function markupDeclarations(xml: string): MarkupDeclaration[] {
  const found: MarkupDeclaration[] = [];
  let i = xml.indexOf("<!");
  while (i >= 0) {
    if (xml.startsWith("<!--", i)) {
      const end = xml.indexOf("-->", i + 4);
      if (end < 0) break;
      i = xml.indexOf("<!", end + 3);
      continue;
    }
    if (xml.startsWith("<![CDATA[", i)) {
      const end = xml.indexOf("]]>", i + 9);
      if (end < 0) break;
      i = xml.indexOf("<!", end + 3);
      continue;
    }
    const word = xml.slice(i + 2, i + 9).toUpperCase();
    if (word === "DOCTYPE") found.push({ kind: "DOCTYPE", at: i, internalSubset: hasInternalSubset(xml, i) });
    else if (word.startsWith("ENTITY")) found.push({ kind: "ENTITY", at: i, internalSubset: false });
    i = xml.indexOf("<!", i + 2);
  }
  return found;
}
