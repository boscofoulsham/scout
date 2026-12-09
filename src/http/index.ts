// HTTP for every source, with record and replay so runs are reproducible and CI needs no network.
// Owned by the lead.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HttpClient, HttpRequest, HttpResponse } from "../types.ts";
import { VERSION } from "../version.ts";

export const USER_AGENT = `scout/${VERSION} (+https://github.com/boscofoulsham/scout)`;

/** Fixture file name for a request: method + URL (+ body), hashed so any URL makes a safe file name. */
export function fixtureKey(req: HttpRequest): string {
  const method = req.method ?? "GET";
  const h = createHash("sha256").update(`${method} ${req.url}\n${req.body ?? ""}`).digest("hex");
  return h.slice(0, 20);
}

export interface Fixture {
  request: { method: string; url: string; body?: string };
  response: HttpResponse;
  recordedAt: string;
}

export class ReplayMissError extends Error {
  readonly url: string;
  constructor(url: string, dir: string) {
    super(`no recorded fixture for ${url} in ${dir}; run once with --record to capture it`);
    this.name = "ReplayMissError";
    this.url = url;
  }
}

/** Serves recorded responses only. Never touches the network. */
export function replayHttp(dir: string): HttpClient {
  return {
    async request(req) {
      const file = join(dir, `${fixtureKey(req)}.json`);
      if (!existsSync(file)) throw new ReplayMissError(req.url, dir);
      const fx = JSON.parse(readFileSync(file, "utf8")) as Fixture;
      return fx.response;
    },
  };
}

/** Wraps a client and writes every response to dir as a fixture. Request headers are never stored. */
export function recordingHttp(inner: HttpClient, dir: string, now: () => Date = () => new Date()): HttpClient {
  return {
    async request(req) {
      const res = await inner.request(req);
      mkdirSync(dir, { recursive: true });
      const keep = ["content-type", "last-modified", "etag"];
      const headers = Object.fromEntries(Object.entries(res.headers).filter(([k]) => keep.includes(k)));
      const fx: Fixture = {
        request: { method: req.method ?? "GET", url: req.url, ...(req.body ? { body: req.body } : {}) },
        response: { ...res, headers },
        recordedAt: now().toISOString(),
      };
      writeFileSync(join(dir, `${fixtureKey(req)}.json`), JSON.stringify(fx, null, 2) + "\n");
      return res;
    },
  };
}

export interface LiveHttpOptions {
  timeoutMs?: number;
  /** Minimum gap between two requests to the same host. Default 1000 ms: be a polite client. */
  perHostIntervalMs?: number;
  /** Largest response body accepted, in bytes. Default 5 MB. */
  maxBytes?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

/** Real network client: identifies itself, rate-limits per host, times out, caps body size. */
export function liveHttp(opts: LiveHttpOptions = {}): HttpClient {
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const interval = opts.perHostIntervalMs ?? 1000;
  const maxBytes = opts.maxBytes ?? 5_000_000;
  const doFetch = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const nextSlot = new Map<string, number>();

  return {
    async request(req) {
      const host = new URL(req.url).host;
      const now = Date.now();
      const slot = Math.max(now, nextSlot.get(host) ?? 0);
      nextSlot.set(host, slot + interval);
      if (slot > now) await sleep(slot - now);

      const res = await doFetch(req.url, {
        method: req.method ?? "GET",
        headers: { "user-agent": USER_AGENT, accept: "application/json, application/xml, text/html;q=0.9, */*;q=0.8", ...req.headers },
        body: req.body,
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
      const buf = await res.arrayBuffer();
      if (buf.byteLength > maxBytes) {
        throw new Error(`response from ${req.url} is ${buf.byteLength} bytes, over the ${maxBytes} byte limit`);
      }
      const headers: Record<string, string> = {};
      res.headers.forEach((v, k) => {
        headers[k.toLowerCase()] = v;
      });
      return { status: res.status, headers, body: new TextDecoder().decode(buf), url: res.url || req.url };
    },
  };
}

/** In-memory client for tests: exact URL -> response. Unknown URLs get a 404. */
export function fakeHttp(routes: Record<string, Partial<HttpResponse> & { body: string }>): HttpClient & {
  calls: HttpRequest[];
} {
  const calls: HttpRequest[] = [];
  return {
    calls,
    async request(req) {
      calls.push(req);
      const r = routes[req.url];
      if (!r) return { status: 404, headers: {}, body: "", url: req.url };
      return { status: r.status ?? 200, headers: r.headers ?? {}, body: r.body, url: r.url ?? req.url };
    },
  };
}
