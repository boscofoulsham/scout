// Optional model access through the Anthropic Messages API. Used only where a pipeline opts in.
// Without ANTHROPIC_API_KEY this returns null and callers mark model steps as skipped.

import type { HttpClient, ModelClient } from "../types.ts";

export const DEFAULT_MODEL = "claude-haiku-5-5";

export function modelFromEnv(
  env: Record<string, string | undefined>,
  http: HttpClient,
  model = DEFAULT_MODEL,
): ModelClient | null {
  const key = env.ANTHROPIC_API_KEY?.trim();
  if (!key) return null;
  const base = (env.ANTHROPIC_BASE_URL?.trim() || "https://api.anthropic.com").replace(/\/+$/, "");
  return {
    model,
    async complete(prompt, opts = {}) {
      const res = await http.request({
        url: `${base}/v1/messages`,
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: opts.maxTokens ?? 600,
          ...(opts.system ? { system: opts.system } : {}),
          messages: [{ role: "user", content: prompt }],
        }),
      });
      if (res.status !== 200) {
        throw new Error(`model call failed with HTTP ${res.status}: ${res.body.slice(0, 200)}`);
      }
      const data = JSON.parse(res.body) as { content?: { type: string; text?: string }[] };
      return (data.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    },
  };
}
