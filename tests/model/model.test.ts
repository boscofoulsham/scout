import { describe, expect, it } from "vitest";
import { fakeHttp } from "../../src/http/index.ts";
import { parsePipeline } from "../../src/config/load.ts";
import { DEFAULT_MODEL, modelFromEnv } from "../../src/model/index.ts";

const URL_ = "https://api.anthropic.com/v1/messages";

describe("modelFromEnv", () => {
  it("is null without a key, so callers report the step as skipped", () => {
    expect(modelFromEnv({}, fakeHttp({}))).toBeNull();
    expect(modelFromEnv({ ANTHROPIC_API_KEY: "  " }, fakeHttp({}))).toBeNull();
  });

  it("sends one Messages API request and returns the text blocks", async () => {
    const http = fakeHttp({ [URL_]: { body: JSON.stringify({ content: [{ type: "text", text: '{"adjust": 3}' }] }) } });
    const model = modelFromEnv({ ANTHROPIC_API_KEY: "test-key" }, http, "claude-haiku-5-5");
    expect(await model?.complete("hello", { system: "be brief", maxTokens: 50 })).toBe('{"adjust": 3}');
    const req = http.calls[0]!;
    expect(req.method).toBe("POST");
    expect(req.headers).toMatchObject({ "x-api-key": "test-key", "anthropic-version": "2023-06-01" });
    expect(JSON.parse(req.body ?? "{}")).toMatchObject({ model: "claude-haiku-5-5", max_tokens: 50, system: "be brief" });
  });

  it("treats a reply with no text as a failure and says why", async () => {
    const http = fakeHttp({ [URL_]: { body: JSON.stringify({ content: [{ type: "thinking" }], stop_reason: "max_tokens" }) } });
    const model = modelFromEnv({ ANTHROPIC_API_KEY: "test-key" }, http);
    await expect(model?.complete("hi")).rejects.toThrow(/no text \(stop_reason max_tokens, blocks: thinking\)/);
  });

  it("fails on non-200 without echoing the key", async () => {
    const http = fakeHttp({ [URL_]: { status: 401, body: '{"error":"invalid x-api-key"}' } });
    const model = modelFromEnv({ ANTHROPIC_API_KEY: "secret-key-123" }, http);
    const err = await model!.complete("hi").catch((e: Error) => e);
    expect(String(err)).toContain("HTTP 401");
    expect(String(err)).not.toContain("secret-key-123");
  });

  it("honours ANTHROPIC_BASE_URL", async () => {
    const http = fakeHttp({ "https://proxy.example/v1/messages": { body: JSON.stringify({ content: [{ type: "text", text: "ok" }] }) } });
    const model = modelFromEnv({ ANTHROPIC_API_KEY: "k", ANTHROPIC_BASE_URL: "https://proxy.example/" }, http);
    expect(await model?.complete("hi")).toBe("ok");
  });
});

describe("DEFAULT_MODEL", () => {
  it("is the model a pipeline gets when it turns model scoring on without naming one", () => {
    const yaml = JSON.stringify({ version: 1, name: "p", kind: "role", sources: [{ id: "feed", type: "rss", url: "https://feeds.example/jobs.xml" }], criteria: { model: { enabled: true } } });
    expect(parsePipeline(yaml).criteria.model?.model).toBe(DEFAULT_MODEL);
    expect(modelFromEnv({ ANTHROPIC_API_KEY: "k" }, fakeHttp({}))?.model).toBe(DEFAULT_MODEL);
  });
});
