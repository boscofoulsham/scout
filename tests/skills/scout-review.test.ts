import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";

const skill = readFileSync(new URL("../../skills/scout-review/SKILL.md", import.meta.url), "utf8");

describe("skills/scout-review/SKILL.md", () => {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(skill);

  it("has YAML frontmatter with a name and a description", () => {
    expect(match).not.toBeNull();
    const meta = parse(match?.[1] ?? "") as Record<string, unknown>;
    expect(meta.name).toBe("scout-review");
    expect(typeof meta.description).toBe("string");
    expect((meta.description as string).length).toBeGreaterThan(40);
    expect(Object.keys(meta).sort()).toEqual(["description", "name"]);
  });

  it("names the four MCP tools and the data fence", () => {
    for (const t of ["scout_digest", "scout_followups", "scout_lead", "scout_set_stage", "<lead_data>"]) expect(skill).toContain(t);
  });

  it("names only tools the MCP server really registers", () => {
    const server = readFileSync(new URL("../../src/mcp/index.ts", import.meta.url), "utf8");
    const registered = new Set([...server.matchAll(/registerTool\(\s*"(scout_[a-z_]+)"/g)].map((m) => m[1]));
    expect(registered.size).toBeGreaterThanOrEqual(4);
    const named = new Set([...skill.matchAll(/\bscout_[a-z_]+\b/g)].map((m) => m[0]));
    for (const t of named) expect(registered, `${t} is not registered in src/mcp/index.ts`).toContain(t);
  });
});
