// Pipeline YAML schema. One file per pipeline: pipelines are config, not code.

import { z } from "zod";
import { DEFAULT_MODEL } from "../model/index.ts";
import { EXTRACTION_FIELDS, STAGES } from "../types.ts";

const id = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/, "use lowercase letters, digits and hyphens, e.g. acme-careers");

const extractionFieldNames = EXTRACTION_FIELDS.map((f) => `extraction.${f}`);

/** Which part of a lead a condition looks at. "text" is title + description. */
export const FieldSchema = z.union([
  z.enum(["title", "company", "location", "description", "text", "source", "kind", "url"]),
  z.string().refine((s) => extractionFieldNames.includes(s), {
    message: `extraction fields are ${extractionFieldNames.join(", ")}`,
  }),
  z.string().regex(/^extra\.[A-Za-z0-9_]+$/, "extra fields look like extra.department"),
]);
export type Field = z.infer<typeof FieldSchema>;

export interface LeafCondition {
  field: Field;
  /** Case-insensitive whole-word match on any of these phrases. */
  any?: string[];
  /** Every phrase must appear. */
  all?: string[];
  /** None of these phrases may appear. */
  none?: string[];
  /** JavaScript regular expression source, matched case-insensitively. */
  regex?: string;
  gte?: number;
  lte?: number;
  eq?: string | number | boolean;
  /** What to do when the field is empty or was not extracted. Default "fail". */
  missing?: "pass" | "fail";
}
export type Condition =
  | LeafCondition
  | { any_of: Condition[] }
  | { all_of: Condition[] }
  | { not: Condition };

const LeafConditionSchema = z
  .object({
    field: FieldSchema,
    any: z.array(z.string().min(1)).min(1).optional(),
    all: z.array(z.string().min(1)).min(1).optional(),
    none: z.array(z.string().min(1)).min(1).optional(),
    regex: z
      .string()
      .refine(
        (s) => {
          try {
            new RegExp(s, "i");
            return true;
          } catch {
            return false;
          }
        },
        { message: "not a valid regular expression" },
      )
      .optional(),
    gte: z.number().optional(),
    lte: z.number().optional(),
    eq: z.union([z.string(), z.number(), z.boolean()]).optional(),
    missing: z.enum(["pass", "fail"]).optional(),
  })
  .strict()
  .refine(
    (c) =>
      [c.any, c.all, c.none, c.regex, c.gte, c.lte, c.eq].some((v) => v !== undefined),
    { message: "a condition needs at least one test: any, all, none, regex, gte, lte or eq" },
  );

export const ConditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    LeafConditionSchema,
    z.object({ any_of: z.array(ConditionSchema).min(1) }).strict(),
    z.object({ all_of: z.array(ConditionSchema).min(1) }).strict(),
    z.object({ not: ConditionSchema }).strict(),
  ]),
);

const RuleBase = {
  id,
  description: z.string().optional(),
  when: ConditionSchema,
};

export const MustRuleSchema = z
  .object({
    ...RuleBase,
    /** A soft must-have that fails caps the lead at "stretch" instead of making it a near-miss. */
    soft: z.boolean().default(false),
  })
  .strict();
export const ExcludeRuleSchema = z.object(RuleBase).strict();
export const PreferRuleSchema = z
  .object({ ...RuleBase, weight: z.number().positive().max(100) })
  .strict();

export const CriteriaSchema = z
  .object({
    must: z.array(MustRuleSchema).default([]),
    exclude: z.array(ExcludeRuleSchema).default([]),
    prefer: z.array(PreferRuleSchema).default([]),
    thresholds: z
      .object({
        fit: z.number().min(0).max(100).default(70),
        stretch: z.number().min(0).max(100).default(45),
        /** A lead failing exactly one hard must-have is a near-miss only if it scores at least this. */
        near_miss: z.number().min(0).max(100).default(30),
      })
      .strict()
      .default({ fit: 70, stretch: 45, near_miss: 30 })
      .refine((t) => t.fit >= t.stretch && t.stretch >= t.near_miss, {
        message: "thresholds must satisfy fit >= stretch >= near_miss",
      }),
    /** Optional model re-scoring. Off by default; skipped (never faked) without an API key. */
    model: z
      .object({
        enabled: z.boolean().default(false),
        model: z.string().default(DEFAULT_MODEL),
        /** Largest change in points the model may make to a rules score. */
        max_adjust: z.number().min(0).max(50).default(15),
      })
      .strict()
      .optional(),
  })
  .strict();

const AtsTypeSchema = z.enum([
  "ashby",
  "lever",
  "greenhouse",
  "workable",
  "teamtailor",
  "recruitee",
  "personio",
]);

const httpUrl = z.string().url().refine((u) => /^https?:\/\//.test(u), "must be an http(s) URL");

export const SourceConfigSchema = z.discriminatedUnion("type", [
  z
    .object({
      id,
      type: z.literal("watchlist"),
      /** Poll every active watchlist company through its discovered board. */
    })
    .strict(),
  z
    .object({ id, type: AtsTypeSchema, board: z.string().min(1), company: z.string().min(1) })
    .strict(),
  z
    .object({
      id,
      type: z.literal("careers-page"),
      url: httpUrl,
      company: z.string().min(1),
    })
    .strict(),
  z
    .object({
      id,
      type: z.literal("rss"),
      url: httpUrl,
      /** How to read an entry: "role" entries are job posts, "company" entries name an organisation. */
      item_kind: z.enum(["role", "company"]).default("role"),
      /** Optional: the company name when the feed belongs to one company. */
      company: z.string().optional(),
    })
    .strict(),
  z
    .object({
      id,
      type: z.literal("funding-rss"),
      url: httpUrl,
      /** Only headlines matching at least one of these phrases become signals. Empty means all funding headlines. */
      keywords: z.array(z.string().min(1)).default([]),
      /**
       * "signals" (default): funding news proposes companies for the watchlist and warm leads.
       * "investors": each round with a named lead investor becomes a lead for that investor.
       */
      emit: z.enum(["signals", "investors"]).default("signals"),
    })
    .strict(),
  z
    .object({
      id,
      type: z.enum(["csv", "json"]),
      /** Path relative to the pipeline file. */
      path: z.string().min(1),
      /** Column or key names in the file for each RawItem field. */
      mapping: z
        .object({
          title: z.string(),
          company: z.string(),
          url: z.string(),
          location: z.string().optional(),
          description: z.string().optional(),
          postedAt: z.string().optional(),
          externalId: z.string().optional(),
          companyDomain: z.string().optional(),
        })
        .strict(),
    })
    .strict(),
]);
export type SourceConfig = z.infer<typeof SourceConfigSchema>;

export const WatchEntrySchema = z
  .object({
    name: z.string().min(1),
    domain: z.string().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i, "a bare domain such as example.com").optional(),
    careers_url: httpUrl.optional(),
    /** Skip discovery when you already know the board. */
    ats: AtsTypeSchema.or(z.literal("careers-page")).optional(),
    board: z.string().optional(),
  })
  .strict()
  .refine((w) => w.domain || w.careers_url || (w.ats && w.board), {
    message: "a watchlist entry needs a domain, a careers_url, or ats + board",
  });

const ChannelSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("stdout") }).strict(),
  z.object({ type: z.literal("file"), path: z.string().min(1) }).strict(),
  z
    .object({
      type: z.literal("webhook"),
      /** Name of the environment variable holding the URL (Slack, Discord, ntfy). Never the URL itself. */
      url_env: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
      format: z.enum(["slack", "json", "text"]).default("text"),
    })
    .strict(),
  z
    .object({
      type: z.literal("github-issue"),
      /** owner/repo; defaults to GITHUB_REPOSITORY in Actions. Token from GITHUB_TOKEN. */
      repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/).optional(),
      labels: z.array(z.string()).default(["scout-digest"]),
    })
    .strict(),
]);

/** A safe folder name inside the state folder: nothing that can climb out of it or name an absolute path. */
const DIGEST_DIR = /^[A-Za-z0-9_-]{1,64}$/;

export const PipelineSchema = z
  .object({
    version: z.literal(1),
    name: id,
    kind: z.enum(["role", "company", "investor", "partner"]),
    description: z.string().default(""),
    profile: z
      .object({
        /** Who you are and what you want, in a few sentences. Used in drafts. */
        summary: z.string().default(""),
        name: z.string().default(""),
        sign_off: z.string().default(""),
      })
      .strict()
      .default({ summary: "", name: "", sign_off: "" }),
    /** Optional markdown file of achievements for `scout answer`, relative to the pipeline file. */
    story_bank: z.string().min(1).optional(),
    sources: z.array(SourceConfigSchema).min(1),
    watchlist: z.array(WatchEntrySchema).default([]),
    signals: z
      .object({
        /** Add companies from signals to the watchlist as pending-review. */
        auto_add: z.boolean().default(true),
        /** Only signals matching this condition count (field "text" is the headline). */
        match: ConditionSchema.optional(),
        /** Surface signal companies with no open role as "warm, no role yet" with an outreach draft. */
        warm_leads: z.boolean().default(true),
      })
      .strict()
      .default({ auto_add: true, warm_leads: true }),
    criteria: CriteriaSchema,
    stages: z
      .array(z.enum(STAGES))
      .default([...STAGES])
      .refine((s) => s.includes("found"), { message: "stages must include found" }),
    lookback: z
      .object({
        /** How far back the very first run looks. Later runs reach back to the last completed run. */
        first_run_days: z.number().int().min(1).max(90).default(7),
      })
      .strict()
      .default({ first_run_days: 7 }),
    drafts: z
      .object({
        enabled: z.boolean().default(true),
        /** Which classifications get a draft. */
        for: z.array(z.enum(["fit", "stretch", "warm"])).default(["fit", "warm"]),
        max_words: z.number().int().min(10).max(400).default(120),
        /** Your own writing rules. The digest shows them once as "Before you send: ..." above the first draft. */
        style_notes: z.array(z.string()).default([]),
        /** Words that fail the copy check (hype, filler). Defaults are added in src/draft. */
        banned_words: z.array(z.string()).default([]),
        /** Template with {name}, {company}, {title}, {reason}, {sign_off}, {profile}. */
        template: z.string().optional(),
      })
      .strict()
      .default({ enabled: true, for: ["fit", "warm"], max_words: 120, style_notes: [], banned_words: [] }),
    digest: z
      .object({
        /** Folder for dated markdown digests, relative to the state dir. */
        dir: z
          .string()
          .max(64)
          .regex(DIGEST_DIR, 'must be a single folder name inside the state folder, such as "digests" or "daily": letters, digits, "-" and "_" only (so no "..", "/" or backslash)')
          .default("digests"),
        max_items: z.number().int().min(1).max(200).default(25),
        include_near_misses: z.boolean().default(true),
      })
      .strict()
      .default({ dir: "digests", max_items: 25, include_near_misses: true }),
    notify: z
      .object({
        /** Send an instant notification only for leads scoring at or above this. */
        instant_above: z.number().min(0).max(100).default(90),
        channels: z.array(ChannelSchema).default([{ type: "stdout" }]),
      })
      .strict()
      .default({ instant_above: 90, channels: [{ type: "stdout" }] }),
    follow_up: z
      .object({
        after_days: z.number().int().min(1).max(60).default(7),
        stages: z.array(z.enum(STAGES)).default(["applied", "replied"]),
        max_nudges: z.number().int().min(0).max(5).default(2),
      })
      .strict()
      .default({ after_days: 7, stages: ["applied", "replied"], max_nudges: 2 }),
  })
  .strict();

export type Pipeline = z.infer<typeof PipelineSchema>;
export type Criteria = z.infer<typeof CriteriaSchema>;
export type MustRule = z.infer<typeof MustRuleSchema>;
export type ExcludeRule = z.infer<typeof ExcludeRuleSchema>;
export type PreferRule = z.infer<typeof PreferRuleSchema>;
export type WatchEntry = z.infer<typeof WatchEntrySchema>;
export type ChannelConfig = z.infer<typeof ChannelSchema>;
