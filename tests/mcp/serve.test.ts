import { request } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { createScoutMcpServer } from "../../src/mcp/index.ts";
import { isLoopback, MAX_BODY_BYTES, serveHttp, tokenMatches, type HttpHandle } from "../../src/mcp/serve.ts";
import { FakeStore, loadedPipeline, makeLead, stateRoot } from "./helpers.ts";

const handles: HttpHandle[] = [];

function factory() {
  const store = new FakeStore(stateRoot());
  store.leads.set("jobs-demo", [makeLead("ashby:kestrel-health-demo:4411")]);
  return () => createScoutMcpServer({ store, pipelines: [loadedPipeline()], now: () => new Date("2026-12-09T10:00:00Z") });
}

async function start(options: { host?: string; token?: string } = {}): Promise<HttpHandle> {
  const handle = await serveHttp(factory(), { port: 0, ...options });
  handles.push(handle);
  return handle;
}

const HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream" };
const INIT = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "0" } } };

function post(handle: HttpHandle, body: unknown, headers: Record<string, string> = {}) {
  return fetch(`http://127.0.0.1:${handle.port}/mcp`, { method: "POST", headers: { ...HEADERS, ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
}

afterEach(async () => {
  await Promise.all(handles.splice(0).map((h) => h.close()));
});

describe("serveHttp", () => {
  it("answers initialize and tools/list over stateless Streamable HTTP", async () => {
    const h = await start();
    expect(h.host).toBe("127.0.0.1");
    const init = await post(h, INIT);
    expect(init.status).toBe(200);
    const initBody = (await init.json()) as { result: { serverInfo: { name: string } } };
    expect(initBody.result.serverInfo.name).toBe("scout");
    expect(init.headers.get("mcp-session-id")).toBeNull();

    const list = await post(h, { jsonrpc: "2.0", id: 2, method: "tools/list" });
    const listBody = (await list.json()) as { result: { tools: { name: string }[] } };
    expect(listBody.result.tools.map((t) => t.name)).toContain("scout_search");
  });

  it("calls a tool in one stateless request", async () => {
    const h = await start();
    const res = await post(h, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "scout_lead", arguments: { id: "ashby:" } } });
    const body = (await res.json()) as { result: { content: { text: string }[] } };
    expect(body.result.content[0]?.text).toContain("Product Analyst");
  });

  it("answers 405 with Allow: POST for anything but POST /mcp", async () => {
    const h = await start();
    const get = await fetch(`http://127.0.0.1:${h.port}/mcp`);
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST");
    const del = await fetch(`http://127.0.0.1:${h.port}/mcp`, { method: "DELETE" });
    expect(del.status).toBe(405);
    const other = await fetch(`http://127.0.0.1:${h.port}/elsewhere`, { method: "POST", body: "{}" });
    expect(other.status).toBe(405);
  });

  it("answers 400 for a body that is not JSON", async () => {
    const h = await start();
    expect((await post(h, "{not json")).status).toBe(400);
  });

  it("answers 413 for a body over 1 MB", async () => {
    const h = await start();
    const res = await post(h, JSON.stringify({ pad: "x".repeat(MAX_BODY_BYTES + 10) }));
    expect(res.status).toBe(413);
  });

  it("refuses a foreign Host header on a loopback listener", async () => {
    const h = await start();
    // fetch will not let a caller set Host, so use node:http directly.
    const status = await new Promise<number>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port: h.port, path: "/mcp", method: "POST", headers: { ...HEADERS, host: "attacker.example" } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on("error", reject);
      req.end(JSON.stringify(INIT));
    });
    expect(status).toBe(403);
  });

  it("requires the token when one is set, even on loopback", async () => {
    const h = await start({ token: "s3cret-token" });
    expect((await post(h, INIT)).status).toBe(401);
    expect((await post(h, INIT, { authorization: "Bearer wrong-token" })).status).toBe(401);
    expect((await post(h, INIT, { authorization: "Bearer s3cret-token" })).status).toBe(200);
  });

  it("refuses to start on a non-loopback host without a token", async () => {
    const saved = process.env.SCOUT_MCP_TOKEN;
    delete process.env.SCOUT_MCP_TOKEN;
    try {
      await expect(serveHttp(factory(), { port: 0, host: "0.0.0.0" })).rejects.toThrow(/SCOUT_MCP_TOKEN/);
    } finally {
      if (saved !== undefined) process.env.SCOUT_MCP_TOKEN = saved;
    }
  });

  it("starts on a non-loopback host when a token is given, and then enforces it", async () => {
    const h = await start({ host: "0.0.0.0", token: "s3cret-token" });
    expect((await post(h, INIT)).status).toBe(401);
    expect((await post(h, INIT, { authorization: "Bearer s3cret-token" })).status).toBe(200);
  });
});

describe("helpers", () => {
  it("recognises loopback hosts", () => {
    for (const h of ["127.0.0.1", "127.1.2.3", "localhost", "::1", "[::1]"]) expect(isLoopback(h)).toBe(true);
    for (const h of ["0.0.0.0", "192.168.1.5", "example.com", "::"]) expect(isLoopback(h)).toBe(false);
  });
  it("compares bearer tokens exactly", () => {
    expect(tokenMatches("Bearer abc", "abc")).toBe(true);
    expect(tokenMatches("Bearer abcd", "abc")).toBe(false);
    expect(tokenMatches("abc", "abc")).toBe(false);
    expect(tokenMatches(undefined, "abc")).toBe(false);
  });
});
