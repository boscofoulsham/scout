// Loads and validates a pipeline YAML file. Errors name the file, the path inside it and the fix.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import type { z } from "zod";
import { PipelineSchema, type Pipeline } from "./schema.ts";

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export interface LoadedPipeline {
  pipeline: Pipeline;
  /** Absolute path of the YAML file. */
  file: string;
  /** Folder of the YAML file; relative paths inside the pipeline resolve from here. */
  dir: string;
}

function formatIssues(issues: z.core.$ZodIssue[], file: string): string {
  const lines = issues.slice(0, 12).map((i) => {
    const where = i.path.length ? i.path.map((p) => (typeof p === "number" ? `[${p}]` : `.${String(p)}`)).join("").replace(/^\./, "") : "(top level)";
    return `  - ${where}: ${i.message}`;
  });
  const more = issues.length > 12 ? `\n  ...and ${issues.length - 12} more` : "";
  return `${file} is not a valid scout pipeline:\n${lines.join("\n")}${more}`;
}

export function parsePipeline(text: string, file = "pipeline.yml"): Pipeline {
  let data: unknown;
  try {
    data = parseYaml(text, { maxAliasCount: 50 });
  } catch (err) {
    throw new ConfigError(`${file} is not valid YAML: ${(err as Error).message}`);
  }
  if (data === null || typeof data !== "object") {
    throw new ConfigError(`${file} is empty or not a YAML mapping`);
  }
  const parsed = PipelineSchema.safeParse(data);
  if (!parsed.success) throw new ConfigError(formatIssues(parsed.error.issues, file));
  const ids = new Set<string>();
  for (const s of parsed.data.sources) {
    if (ids.has(s.id)) throw new ConfigError(`${file}: source id "${s.id}" is used twice`);
    ids.add(s.id);
  }
  const ruleIds = new Set<string>();
  const c = parsed.data.criteria;
  for (const r of [...c.must, ...c.exclude, ...c.prefer]) {
    if (ruleIds.has(r.id)) throw new ConfigError(`${file}: criteria rule id "${r.id}" is used twice`);
    ruleIds.add(r.id);
  }
  return parsed.data;
}

export function loadPipeline(path: string): LoadedPipeline {
  const file = resolve(path);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new ConfigError(`cannot read pipeline file ${path}`);
  }
  return { pipeline: parsePipeline(text, path), file, dir: dirname(file) };
}
