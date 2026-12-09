import { cpSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { parsePipeline } from "../../src/config/load.ts";
import type { LoadedPipeline } from "../../src/config/load.ts";
import type { Digest, Lead, RunState, SeenEntry, Store, WatchCompany } from "../../src/types.ts";

export const FIXTURES = join(import.meta.dirname, "..", "fixtures", "mcp");

export function loadedPipeline(name = "jobs-demo"): LoadedPipeline {
  const yaml = readFileSync(join(FIXTURES, "jobs-demo.yml"), "utf8").replace("name: jobs-demo", `name: ${name}`);
  return { pipeline: parsePipeline(yaml, `${name}.yml`), file: `/tmp/${name}.yml`, dir: "/tmp" };
}

export function makeLead(id: string, over: Partial<Lead> = {}): Lead {
  return {
    id,
    pipeline: "jobs-demo",
    kind: "role",
    title: "Product Analyst",
    company: "Kestrel Health",
    companyKey: "kestrel health",
    location: "London",
    url: `https://kestrelhealth.example/jobs/${id}`,
    description: "Work on analytics for a seed-stage company.",
    firstSeenAt: "2026-12-01T09:00:00.000Z",
    lastSeenAt: "2026-12-08T09:00:00.000Z",
    status: "open",
    sources: [{ sourceId: "kestrel-ashby", sourceType: "ashby", url: `https://kestrelhealth.example/jobs/${id}`, firstSeenAt: "2026-12-01T09:00:00.000Z", lastSeenAt: "2026-12-08T09:00:00.000Z" }],
    stage: "found",
    stageHistory: [{ stage: "found", at: "2026-12-01T09:00:00.000Z" }],
    drafts: [],
    ...over,
  };
}

export function makeWatch(name: string, over: Partial<WatchCompany> = {}): WatchCompany {
  return { name, origin: "config", status: "active", ...over };
}

/** In-memory Store. State is plain arrays per pipeline so tests can inspect what was saved. */
export class FakeStore implements Store {
  leads = new Map<string, Lead[]>();
  seen = new Map<string, SeenEntry[]>();
  watch = new Map<string, WatchCompany[]>();
  readonly root: string;
  constructor(root: string) {
    this.root = root;
  }
  dir(pipeline: string): string {
    return join(this.root, pipeline);
  }
  loadLeads(pipeline: string): Lead[] {
    return structuredClone(this.leads.get(pipeline) ?? []);
  }
  saveLeads(pipeline: string, leads: Lead[]): void {
    this.leads.set(pipeline, structuredClone(leads));
  }
  loadSeen(pipeline: string): SeenEntry[] {
    return this.seen.get(pipeline) ?? [];
  }
  addSeen(pipeline: string, entries: SeenEntry[]): void {
    this.seen.set(pipeline, [...(this.seen.get(pipeline) ?? []), ...entries]);
  }
  loadRunState(pipeline: string): RunState {
    return { pipeline, runs: [] };
  }
  saveRunState(): void {}
  loadWatchlist(pipeline: string): WatchCompany[] {
    return structuredClone(this.watch.get(pipeline) ?? []);
  }
  saveWatchlist(pipeline: string, companies: WatchCompany[]): void {
    this.watch.set(pipeline, structuredClone(companies));
  }
  writeDigest(_pipeline: string, _digest: Digest, _markdown: string): string {
    return "";
  }
}

/** A temp state root with the two fixture digests under jobs-demo/digests. */
export function stateRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "scout-mcp-"));
  const digests = join(root, "jobs-demo", "digests");
  mkdirSync(digests, { recursive: true });
  cpSync(join(FIXTURES, "digest-2026-12-08.md"), join(digests, "2026-12-08.md"));
  cpSync(join(FIXTURES, "digest-2026-12-09.md"), join(digests, "2026-12-09.md"));
  return root;
}

export async function connect(server: McpServer): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(clientSide);
  return client;
}

export interface CallResult {
  text: string;
  isError: boolean;
}

export async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<CallResult> {
  const res = await client.callTool({ name, arguments: args });
  const content = res.content as { type: string; text: string }[];
  return { text: content.map((c) => c.text).join("\n"), isError: res.isError === true };
}
