// Builds Source objects from a pipeline's source config.
// Every adapter returns warnings instead of throwing, so one broken board never stops a run.

import type { SourceConfig } from "../config/schema.ts";
import type { Source, SourceResult, WatchCompany } from "../types.ts";
import { fetchCareersPage } from "./careers-page.ts";
import { fetchAtsBoard } from "./ats/index.ts";
import { readImport } from "./import/index.ts";
import { fetchFeed } from "./rss/index.ts";
import { fetchFundingSignals } from "./rss/funding.ts";

const empty = (): SourceResult => ({ items: [], signals: [], warnings: [] });

async function guard(id: string, fn: () => Promise<SourceResult> | SourceResult): Promise<SourceResult> {
  try {
    return await fn();
  } catch (err) {
    return { ...empty(), warnings: [`${id}: ${(err as Error).message}`] };
  }
}

export function buildSource(
  cfg: SourceConfig,
  deps: { pipelineDir: string; watchlist: () => WatchCompany[] },
): Source {
  switch (cfg.type) {
    case "watchlist":
      return {
        id: cfg.id,
        type: cfg.type,
        async fetch({ ctx }) {
          const out = empty();
          for (const c of deps.watchlist()) {
            if (c.status !== "active" || !c.ats) continue;
            const ats = c.ats;
            const r = await guard(`${cfg.id}/${c.name}`, () => {
              if (ats === "careers-page") {
                if (!c.careersUrl) return { ...empty(), warnings: [`${c.name}: careers-page source has no URL`] };
                return fetchCareersPage(c.careersUrl, c.name, { ctx, sourceId: cfg.id });
              }
              if (!c.boardId) return { ...empty(), warnings: [`${c.name}: no board id discovered yet`] };
              return fetchAtsBoard(ats, c.boardId, c.name, { ctx, sourceId: cfg.id });
            });
            for (const item of r.items) if (!item.companyDomain && c.domain) item.companyDomain = c.domain;
            out.items.push(...r.items);
            out.signals.push(...r.signals);
            out.warnings.push(...r.warnings);
            if (r.partial) out.partial = true;
          }
          return out;
        },
      };
    case "ashby":
    case "lever":
    case "greenhouse":
    case "workable":
    case "teamtailor":
    case "recruitee":
    case "personio":
      return {
        id: cfg.id,
        type: cfg.type,
        fetch: ({ ctx }) => guard(cfg.id, () => fetchAtsBoard(cfg.type, cfg.board, cfg.company, { ctx, sourceId: cfg.id })),
      };
    case "careers-page":
      return {
        id: cfg.id,
        type: cfg.type,
        fetch: ({ ctx }) => guard(cfg.id, () => fetchCareersPage(cfg.url, cfg.company, { ctx, sourceId: cfg.id })),
      };
    case "rss":
      return {
        id: cfg.id,
        type: cfg.type,
        fetch: ({ ctx, since }) =>
          guard(cfg.id, () =>
            fetchFeed(cfg.url, { ctx, sourceId: cfg.id, since, itemKind: cfg.item_kind, company: cfg.company }),
          ),
      };
    case "funding-rss":
      return {
        id: cfg.id,
        type: cfg.type,
        fetch: ({ ctx, since }) =>
          guard(cfg.id, () => fetchFundingSignals(cfg.url, { ctx, sourceId: cfg.id, since, keywords: cfg.keywords, emit: cfg.emit })),
      };
    case "csv":
    case "json":
      return {
        id: cfg.id,
        type: cfg.type,
        fetch: ({ ctx }) => guard(cfg.id, () => readImport(cfg, deps.pipelineDir, ctx.now().toISOString())),
      };
  }
}
