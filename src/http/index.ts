// HTTP for every source, with record and replay so runs are reproducible and CI needs no network.
// Owned by the lead.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HttpClient, HttpRequest, HttpResponse } from "../types.ts";
import { VERSION } from "../version.ts";
import { assertPublicHost, systemResolver, type Resolver } from "./address.ts";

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

/**
 * Wraps a client and writes every response to dir as a fixture. Request headers are never stored.
 * Only GET requests are recorded: a POST carries webhook URLs, model prompts or other private data,
 * and must never land in a fixture folder that people commit.
 */
export function recordingHttp(inner: HttpClient, dir: string, now: () => Date = () => new Date()): HttpClient {
  return {
    async request(req) {
      const method = req.method ?? "GET";
      if (method !== "GET") throw new Error(`refusing to record a ${method} request to ${new URL(req.url).origin}: only GET responses are recorded`);
      const res = await inner.request(req);
      mkdirSync(dir, { recursive: true });
      const keep = ["content-type", "last-modified", "etag"];
      const headers = Object.fromEntries(Object.entries(res.headers).filter(([k]) => keep.includes(k)));
      const fx: Fixture = {
        request: { method, url: req.url, ...(req.body ? { body: req.body } : {}) },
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
  /**
   * Allow requests to loopback, private, link-local and unique-local addresses. Default false:
   * fetched pages decide where redirects go, and must not reach services on the local network.
   */
  allowPrivate?: boolean;
  fetchImpl?: typeof fetch;
  /** Hostname to addresses, for the private-address check. Default: the system resolver. */
  resolve?: Resolver;
  sleep?: (ms: number) => Promise<void>;
}

/** Most redirects followed for one GET. */
export const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** Reads the body with a running byte count and stops reading as soon as it passes the limit. */
async function readCapped(res: Response, maxBytes: number, url: string): Promise<Uint8Array> {
  const tooBig = (size: string) => new Error(`response from ${url} is ${size}, over the ${maxBytes} byte limit`);
  const declared = Number(res.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel();
    throw tooBig(`${declared} bytes`);
  }
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw tooBig(`more than ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}

/**
 * Real network client: identifies itself, rate-limits per host, times out, caps body size, and
 * refuses private addresses. GET and HEAD follow up to MAX_REDIRECTS redirects by hand, checking
 * each hop and dropping the caller's headers (API keys among them) once the origin changes.
 * Other methods never follow a redirect: the 3xx response is returned as it is.
 */
export function liveHttp(opts: LiveHttpOptions = {}): HttpClient {
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const interval = opts.perHostIntervalMs ?? 1000;
  const maxBytes = opts.maxBytes ?? 5_000_000;
  const doFetch = opts.fetchImpl ?? fetch;
  const resolve = opts.resolve ?? systemResolver;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const nextSlot = new Map<string, number>();

  async function waitTurn(host: string): Promise<void> {
    const now = Date.now();
    const slot = Math.max(now, nextSlot.get(host) ?? 0);
    nextSlot.set(host, slot + interval);
    if (slot > now) await sleep(slot - now);
  }

  return {
    async request(req) {
      const method = req.method ?? "GET";
      const follows = method === "GET" || method === "HEAD";
      const base = { "user-agent": USER_AGENT, accept: "application/json, application/xml, text/html;q=0.9, */*;q=0.8" };
      let headers: Record<string, string> = { ...base, ...req.headers };
      // One deadline for the whole exchange: every hop and the body read share it.
      const signal = AbortSignal.timeout(timeoutMs);
      let current = new URL(req.url);
      let res: Response;
      for (let hops = 0; ; hops++) {
        if (current.protocol !== "http:" && current.protocol !== "https:") {
          throw new Error(`refusing to fetch ${current.href}: only http and https are allowed`);
        }
        if (!opts.allowPrivate) await assertPublicHost(current, resolve);
        await waitTurn(current.host);
        res = await doFetch(current.href, { method, headers, body: req.body, redirect: "manual", signal });
        const location = res.headers.get("location");
        if (!follows || !REDIRECT_STATUSES.has(res.status) || !location) break;
        await res.body?.cancel();
        if (hops >= MAX_REDIRECTS) throw new Error(`too many redirects from ${req.url} (more than ${MAX_REDIRECTS})`);
        const next = new URL(location, current);
        if (next.origin !== current.origin) headers = { ...base };
        current = next;
      }
      const buf = await readCapped(res, maxBytes, current.href);
      const out: Record<string, string> = {};
      res.headers.forEach((v, k) => {
        out[k.toLowerCase()] = v;
      });
      const finalUrl = current.href === new URL(req.url).href ? req.url : current.href;
      return { status: res.status, headers: out, body: new TextDecoder().decode(buf), url: finalUrl };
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
