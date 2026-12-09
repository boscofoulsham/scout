// scout as an MCP server. Every tool reads local state; only scout_set_stage and scout_watchlist
// (approve or reject) change it, and nothing here ever sends anything to anyone.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { LoadedPipeline } from "../config/load.ts";
import type { Pipeline } from "../config/schema.ts";
import { insights, renderInsights } from "../learn/index.ts";
import type { DueFollowUp } from "../pipeline/index.ts";
import { STAGES, type Lead, type SeenEntry, type Store } from "../types.ts";
import { findWatchEntries } from "../util/id.ts";
import { dayOf, leadDetail, leadLine, oneLine, watchLine, withNotice } from "./format.ts";
import { fail, findLead, findPipeline, ok, selectPipelines, type Found } from "./lookup.ts";

export { serveHttp, serveStdio } from "./serve.ts";

/** The part of src/pipeline this server needs. Injectable so tests do not depend on that module. */
export interface ScoutMcpModules {
  dueFollowUps: (leads: Lead[], rules: Pipeline["follow_up"], now: Date) => DueFollowUp[];
}

export interface ScoutMcpOptions {
  store: Store;
  pipelines: LoadedPipeline[];
  now: () => Date;
  /** Defaults to src/pipeline/index.ts, loaded on first use. */
  modules?: ScoutMcpModules;
}

interface ToolResult {
  [key: string]: unknown;
  content: { type: "text"; text: string }[];
  isError?: boolean;
}

const textResult = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const errorResult = (message: string): ToolResult => ({ content: [{ type: "text", text: message }], isError: true });
const fromFailure = (found: Found<unknown>): ToolResult => errorResult(found.ok ? "unexpected success" : found.message);

/** Handlers never throw into the protocol layer: a bug or a bad state file becomes an isError result. */
async function guarded(body: () => ToolResult | Promise<ToolResult>): Promise<ToolResult> {
  try {
    return await body();
  } catch (err) {
    return errorResult(`scout could not do that: ${oneLine(err instanceof Error ? err.message : String(err), 300)}`);
  }
}

const pipelineArg = z.string().min(1).max(64).optional().describe("Pipeline name. Optional when only one pipeline is configured.");
const idArg = z.string().min(1).max(200).describe("Lead id, or a unique prefix of it.");
const DIGEST_FILE = /^(\d{4}-\d{2}-\d{2})\.md$/;
const DIGEST_CAP_BYTES = 200_000;
const SEARCH_DEFAULT = 20;
const SEARCH_MAX = 50;
const DECISION_OUTCOMES = new Set(["approved", "applied", "rejected"]);

function readDigest(store: Store, loaded: LoadedPipeline, date: string | undefined): Found<string> {
  const dir = join(store.dir(loaded.pipeline.name), loaded.pipeline.digest.dir);
  const available = existsSync(dir) ? readdirSync(dir).filter((f) => DIGEST_FILE.test(f)).sort() : [];
  const file = date ? `${date}.md` : available[available.length - 1];
  if (!file || !available.includes(file)) {
    const have = available.length ? `Available dates: ${available.slice(-5).map((f) => f.slice(0, 10)).join(", ")}.` : "No digests have been written yet.";
    return fail(date ? `No digest for ${date} in pipeline ${loaded.pipeline.name}. ${have}` : `No digests found for pipeline ${loaded.pipeline.name}. ${have}`);
  }
  const path = join(dir, file);
  const size = statSync(path).size;
  const body = readFileSync(path, "utf8").slice(0, DIGEST_CAP_BYTES);
  return ok(`Digest ${file.slice(0, 10)} for ${loaded.pipeline.name}${size > DIGEST_CAP_BYTES ? " (truncated)" : ""}\n\n${body}`);
}

export function createScoutMcpServer(opts: ScoutMcpOptions): McpServer {
  const { store, pipelines, now } = opts;
  const server = new McpServer({ name: "scout", version: "0.0.0" });
  const readOnly = { readOnlyHint: true, openWorldHint: false } as const;

  server.registerTool(
    "scout_digest",
    {
      title: "Latest digest",
      description: "Show the newest daily digest for a pipeline, or the one for a given date. Read only.",
      inputSchema: {
        pipeline: pipelineArg,
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD").optional().describe("Digest date. Defaults to the newest."),
      },
      annotations: readOnly,
    },
    ({ pipeline, date }) =>
      guarded(() => {
        const loaded = findPipeline(pipelines, pipeline);
        if (!loaded.ok) return fromFailure(loaded);
        const digest = readDigest(store, loaded.value, date);
        return digest.ok ? textResult(withNotice(digest.value)) : fromFailure(digest);
      }),
  );

  server.registerTool(
    "scout_search",
    {
      title: "Search leads",
      description: "List leads matching a text query and filters, newest first, one compact line each. Read only.",
      inputSchema: {
        pipeline: pipelineArg,
        query: z.string().max(200).optional().describe("Case-insensitive text in the title, company or location."),
        classification: z.enum(["fit", "stretch", "near-miss", "reject"]).optional(),
        stage: z.enum(STAGES).optional(),
        status: z.enum(["open", "closed", "unknown"]).optional(),
        limit: z.number().int().min(1).max(SEARCH_MAX).optional().describe(`Default ${SEARCH_DEFAULT}, at most ${SEARCH_MAX}.`),
      },
      annotations: readOnly,
    },
    ({ pipeline, query, classification, stage, status, limit }) =>
      guarded(() => {
        const selected = selectPipelines(pipelines, pipeline);
        if (!selected.ok) return fromFailure(selected);
        const needle = query?.trim().toLowerCase();
        const matches = selected.value
          .flatMap((p) => store.loadLeads(p.pipeline.name))
          .filter((l) => !classification || l.score?.classification === classification)
          .filter((l) => !stage || l.stage === stage)
          .filter((l) => !status || l.status === status)
          .filter((l) => !needle || [l.title, l.company, l.location ?? ""].some((f) => f.toLowerCase().includes(needle)))
          .sort((a, b) => b.firstSeenAt.localeCompare(a.firstSeenAt) || a.id.localeCompare(b.id));
        const shown = matches.slice(0, limit ?? SEARCH_DEFAULT);
        if (shown.length === 0) return textResult("No leads match.");
        const header = `${shown.length} of ${matches.length} matching leads, newest first (id | stage | score | role | status | first seen)`;
        return textResult(withNotice([header, ...shown.map((l) => leadLine(l, selected.value.length > 1))].join("\n")));
      }),
  );

  server.registerTool(
    "scout_lead",
    {
      title: "Lead detail",
      description: "Full detail of one lead: sources, extracted fields with evidence, score rules, stage history and drafts. Read only.",
      inputSchema: { id: idArg, pipeline: pipelineArg },
      annotations: readOnly,
    },
    ({ id, pipeline }) =>
      guarded(() => {
        const selected = selectPipelines(pipelines, pipeline);
        if (!selected.ok) return fromFailure(selected);
        const found = findLead(store, selected.value, id);
        return found.ok ? textResult(withNotice(leadDetail(found.value.lead))) : fromFailure(found);
      }),
  );

  server.registerTool(
    "scout_set_stage",
    {
      title: "Move a lead to a stage",
      description:
        "Record that a lead moved to a stage (for example approved, applied or rejected). Changes scout's own state only; it never contacts anyone or submits anything.",
      inputSchema: {
        id: idArg,
        stage: z.enum(STAGES),
        note: z.string().max(500).optional(),
        pipeline: pipelineArg,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ id, stage, note, pipeline }) =>
      guarded(() => {
        const selected = selectPipelines(pipelines, pipeline);
        if (!selected.ok) return fromFailure(selected);
        const found = findLead(store, selected.value, id);
        if (!found.ok) return fromFailure(found);
        const { loaded, lead } = found.value;
        const name = loaded.pipeline.name;
        if (!loaded.pipeline.stages.includes(stage)) {
          return errorResult(`Stage "${stage}" is not used by pipeline ${name}. Its stages are: ${loaded.pipeline.stages.join(", ")}.`);
        }
        if (lead.stage === stage) return textResult(`Lead ${oneLine(lead.id, 200)} is already at stage ${stage}. Nothing changed.`);

        const at = now().toISOString();
        const moved: Lead = { ...lead, stage, stageHistory: [...lead.stageHistory, { stage, at, ...(note ? { note } : {}) }] };
        store.saveLeads(name, store.loadLeads(name).map((l) => (l.id === lead.id ? moved : l)));
        if (DECISION_OUTCOMES.has(stage)) {
          const entry: SeenEntry = { leadId: lead.id, aliases: [], outcome: stage as SeenEntry["outcome"], at, ...(note ? { reason: note } : {}) };
          store.addSeen(name, [entry]);
        }
        const history = moved.stageHistory.slice(-3).map((e) => `${dayOf(e.at)} ${e.stage}`).join(", ");
        return textResult(`${oneLine(lead.id, 200)} moved from ${lead.stage} to ${stage} in pipeline ${name}. Recent history: ${history}.`);
      }),
  );

  server.registerTool(
    "scout_followups",
    {
      title: "Follow-ups due",
      description: "Leads that have been quiet long enough to need a follow-up, per each pipeline's follow_up rules. Read only; nothing is sent.",
      inputSchema: { pipeline: pipelineArg },
      annotations: readOnly,
    },
    ({ pipeline }) =>
      guarded(async () => {
        const selected = selectPipelines(pipelines, pipeline);
        if (!selected.ok) return fromFailure(selected);
        const modules = opts.modules ?? (await import("../pipeline/index.ts"));
        const lines = selected.value.flatMap((p) =>
          modules
            .dueFollowUps(store.loadLeads(p.pipeline.name), p.pipeline.follow_up, now())
            .map((d) => `${selected.value.length > 1 ? `[${p.pipeline.name}] ` : ""}${d.lead.id} | ${d.lead.stage} | quiet ${d.quietDays} days | nudge ${d.nudge} | ${oneLine(d.lead.title, 100)} at ${oneLine(d.lead.company, 60)}`),
        );
        return textResult(lines.length === 0 ? "No follow-ups are due." : withNotice([`${lines.length} follow-up${lines.length === 1 ? "" : "s"} due`, ...lines].join("\n")));
      }),
  );

  server.registerTool(
    "scout_watchlist",
    {
      title: "Watchlist",
      description:
        "List watched companies, or approve or reject a company waiting in pending-review. Approving only lets scout poll that company's public careers board.",
      inputSchema: {
        pipeline: pipelineArg,
        action: z.enum(["list", "approve", "reject"]),
        name: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe("Company name or its 7-character handle (shown by list and in the digest), required for approve and reject."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ pipeline, action, name }) =>
      guarded(() => {
        const loaded = findPipeline(pipelines, pipeline);
        if (!loaded.ok) return fromFailure(loaded);
        const pipelineName = loaded.value.pipeline.name;
        const companies = store.loadWatchlist(pipelineName);
        if (action === "list") {
          return textResult(companies.length === 0 ? "The watchlist is empty." : withNotice([`${companies.length} companies (handle | name | status | origin | board)`, ...companies.map(watchLine)].join("\n")));
        }
        if (!name) return errorResult(`"name" is required to ${action} a company.`);
        const matches = findWatchEntries(companies, name);
        const [target] = matches;
        if (!target) return errorResult(`No company called "${oneLine(name, 80)}" on the ${pipelineName} watchlist. Use action "list" to see names and handles.`);
        if (matches.length > 1) return errorResult(`More than one company matches "${oneLine(name, 80)}" on the ${pipelineName} watchlist.`);
        // The name came from a fetched headline, so it is quoted and flattened, never echoed raw.
        const label = `"${oneLine(target.name, 100)}"`;
        if (target.status !== "pending-review") {
          return errorResult(`${label} is ${target.status}, not pending-review, so it cannot be ${action === "approve" ? "approved" : "rejected"} here.`);
        }
        const status = action === "approve" ? "active" : "rejected";
        store.saveWatchlist(pipelineName, companies.map((c) => (c === target ? { ...c, status } : c)));
        return textResult(`${label} is now ${status} on the ${pipelineName} watchlist.`);
      }),
  );

  server.registerTool(
    "scout_insights",
    {
      title: "Outcome insights",
      description: "Reply and interview rates by source, role type, company stage, outreach style and classification, with honest uncertainty. Read only.",
      inputSchema: { pipeline: pipelineArg },
      annotations: readOnly,
    },
    ({ pipeline }) =>
      guarded(() => {
        const selected = selectPipelines(pipelines, pipeline);
        if (!selected.ok) return fromFailure(selected);
        const reports = selected.value.map((p) => renderInsights(insights(store.loadLeads(p.pipeline.name), p.pipeline.name)));
        return textResult(reports.join("\n"));
      }),
  );

  return server;
}
