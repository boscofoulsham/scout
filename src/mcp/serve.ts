// Transports for the scout MCP server: stdio for local clients, stateless Streamable HTTP for the rest.

import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

export const MAX_BODY_BYTES = 1024 * 1024;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export async function serveStdio(server: McpServer): Promise<void> {
  await server.connect(new StdioServerTransport());
}

export interface ServeHttpOptions {
  port: number;
  /** Defaults to 127.0.0.1. */
  host?: string;
  /** Bearer token. Defaults to the SCOUT_MCP_TOKEN environment variable. */
  token?: string;
}

export interface HttpHandle {
  server: Server;
  port: number;
  host: string;
  close(): Promise<void>;
}

export function isLoopback(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.toLowerCase()) || /^127(\.\d{1,3}){3}$/.test(host);
}

/** Hashing first gives timingSafeEqual equal-length inputs without leaking the token length. */
export function tokenMatches(header: string | undefined, token: string): boolean {
  const match = /^Bearer (.+)$/.exec(header ?? "");
  if (!match?.[1]) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(match[1]), digest(token));
}

function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  if (res.headersSent) return;
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

const rpcError = (code: number, message: string) => ({ jsonrpc: "2.0", error: { code, message }, id: null });

class BodyTooLarge extends Error {}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new BodyTooLarge());
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/** Serves POST /mcp. Each request gets its own server and transport, so there is no session state to leak. */
export async function serveHttp(makeServer: () => McpServer, options: ServeHttpOptions): Promise<HttpHandle> {
  const host = options.host ?? "127.0.0.1";
  const token = options.token ?? process.env.SCOUT_MCP_TOKEN;
  const loopback = isLoopback(host);
  if (!loopback && !token) {
    throw new Error(`Refusing to listen on ${host} without a bearer token. Set SCOUT_MCP_TOKEN, or bind to 127.0.0.1.`);
  }

  const http = createServer((req, res) => {
    void handle(req, res).catch(() => sendJson(res, 500, rpcError(-32603, "Internal server error")));
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = (req.url ?? "").split("?")[0];
    if (req.method !== "POST" || path !== "/mcp") {
      sendJson(res, 405, rpcError(-32000, "Method not allowed. Use POST /mcp."), { allow: "POST" });
      return;
    }
    // A loopback listener must still refuse foreign Host headers, or a web page could rebind DNS to reach it.
    if (loopback && !isLoopback((req.headers.host ?? "").replace(/:\d+$/, ""))) {
      sendJson(res, 403, rpcError(-32000, "Forbidden host"));
      return;
    }
    if (token && !tokenMatches(req.headers.authorization, token)) {
      sendJson(res, 401, rpcError(-32001, "Missing or wrong bearer token"), { "www-authenticate": "Bearer" });
      return;
    }

    const tooLarge = () => {
      res.once("finish", () => req.destroy());
      sendJson(res, 413, rpcError(-32000, `Request body is over ${MAX_BODY_BYTES} bytes`), { connection: "close" });
    };
    // A declared length lets us refuse before reading anything; chunked bodies are counted as they arrive.
    if (Number(req.headers["content-length"]) > MAX_BODY_BYTES) {
      tooLarge();
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readBody(req));
    } catch (err) {
      if (err instanceof BodyTooLarge) tooLarge();
      else sendJson(res, 400, rpcError(-32700, "Parse error: body is not valid JSON"));
      return;
    }

    const server = makeServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, parsed);
  }

  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(options.port, host, () => {
      http.off("error", reject);
      resolve();
    });
  });
  const port = (http.address() as AddressInfo).port;
  return {
    server: http,
    port,
    host,
    close: () =>
      new Promise<void>((resolve, reject) => {
        http.close((err) => (err ? reject(err) : resolve()));
        http.closeAllConnections();
      }),
  };
}
