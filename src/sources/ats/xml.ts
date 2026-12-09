// XML reading shared by the Personio and Teamtailor parsers.
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { markupDeclarations } from "../xml-declarations.ts";
import { isRecord } from "./shared.ts";

/**
 * Standard XML entities are decoded; DOCTYPE declarations (and so custom or external entities) are
 * refused before parsing. Text inside CDATA and comments is not a declaration, so a job description
 * quoting "<!DOCTYPE html>" in CDATA is fine. Values stay strings so ids like "007" are not turned
 * into numbers.
 */
export function parseXml(body: string, label: string): Record<string, unknown> {
  if (markupDeclarations(body).length > 0) throw new Error(`${label} contains a DOCTYPE, which is not accepted`);
  const valid = XMLValidator.validate(body);
  if (valid !== true) throw new Error(`malformed ${label}: ${valid.err.msg}`);
  const parser = new XMLParser({
    ignoreAttributes: true,
    removeNSPrefix: true,
    parseTagValue: false,
    processEntities: true,
    htmlEntities: false,
    isArray: (name) => ["position", "jobDescription", "item"].includes(name),
  });
  const doc: unknown = parser.parse(body);
  if (!isRecord(doc)) throw new Error(`empty ${label}`);
  return doc;
}
