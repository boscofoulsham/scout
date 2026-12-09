// Notifications go to the user themself: their own webhook, their own GitHub repo, a file in the state folder, or stdout.
// Nothing here messages a lead. A channel failing becomes a line in the result; this function never throws,
// and no returned line contains a webhook URL or token.
import { existsSync, mkdirSync, lstatSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { ChannelConfig, Pipeline } from "../config/schema.ts";
import { escapeInline, safeUrl } from "../digest/render.ts";
import type { Digest, HttpClient, ReviewItem } from "../types.ts";
import { singleLine } from "../util/text.ts";
import { markdownToSlack, truncate } from "./slack.ts";

type Deps = { env: Record<string, string | undefined>; http: HttpClient; stateDir: string; stdout: (s: string) => void };
type Webhook = Extract<ChannelConfig, { type: "webhook" }>;
type GithubIssue = Extract<ChannelConfig, { type: "github-issue" }>;

const SLACK_LIMIT = 3000;
const ISSUE_LIMIT = 60_000;
const INSTANT_LISTED = 10;

function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function within(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

function withinOrSame(root: string, target: string): boolean {
  return target === root || within(root, target);
}

/** The deepest folder on the way to `dir` that already exists (`dir` is absolute, so "/" ends the walk). */
function deepestExisting(dir: string): string {
  let d = dir;
  while (!existsSync(d) && dirname(d) !== d) d = dirname(d);
  return d;
}

/**
 * Writes inside the state folder only. Checks both the written path and, through symlinks, where it
 * really lands. The check runs before any folder is created, so a symlink inside the state folder
 * cannot make scout create folders elsewhere; it runs again after, in case a folder was swapped.
 */
function writeInsideState(stateDir: string, path: string, content: string): string {
  const root = resolve(stateDir);
  const target = resolve(root, path);
  if (!within(root, target)) throw new Error(`path "${path}" is outside the state folder`);
  mkdirSync(root, { recursive: true });
  const realRoot = realpathSync(root);
  if (!withinOrSame(realRoot, realpathSync(deepestExisting(dirname(target))))) {
    throw new Error(`path "${path}" resolves outside the state folder`);
  }
  mkdirSync(dirname(target), { recursive: true });
  if (!within(realRoot, join(realpathSync(dirname(target)), basename(target)))) {
    throw new Error(`path "${path}" resolves outside the state folder`);
  }
  try {
    if (lstatSync(target).isSymbolicLink()) throw new Error(`path "${path}" is a symbolic link`);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  writeFileSync(target, content);
  return relative(root, target);
}

function instantItems(digest: Digest, threshold: number): ReviewItem[] {
  return [...digest.newFits, ...digest.newStretches].filter((i) => i.score >= threshold).sort((a, b) => b.score - a.score);
}

function pointer(pipeline: Pipeline, digest: Digest): string {
  return `(truncated, full digest in ${pipeline.digest.dir}/${digest.date}.md)`;
}

function postWebhook(http: HttpClient, url: string, format: Webhook["format"], payload: { json: unknown; text: string; slack: string }) {
  const body =
    format === "json"
      ? { type: "application/json", text: JSON.stringify(payload.json) }
      : format === "slack"
        ? { type: "application/json", text: JSON.stringify({ text: payload.slack }) }
        : { type: "text/plain; charset=utf-8", text: payload.text };
  return http.request({ url, method: "POST", headers: { "content-type": body.type }, body: body.text });
}

function instantPayload(items: ReviewItem[], digest: Digest) {
  const listed = items.slice(0, INSTANT_LISTED);
  const lines = listed.map((i) => `${singleLine(i.title)}, ${singleLine(i.company)}: ${Math.round(i.score)}/100 ${safeUrl(i.url) ?? ""}`.trimEnd());
  const extra = items.length > listed.length ? [`and ${items.length - listed.length} more in the digest`] : [];
  const head = `${digest.pipeline}: ${items.length} high-scoring lead${items.length === 1 ? "" : "s"}`;
  const slackLines = listed.map((i) => {
    const url = safeUrl(i.url);
    // Escaped as digest text first, so a title holding [label](url) cannot become a Slack link.
    const title = markdownToSlack(`**${escapeInline(i.title.replace(/[*_`]/g, ""))}**`);
    const company = markdownToSlack(escapeInline(i.company.replace(/[*_`]/g, "")));
    return `• ${title}, ${company}: ${Math.round(i.score)}/100${url ? ` <${url}|link>` : ""}`;
  });
  return {
    json: { pipeline: digest.pipeline, date: digest.date, instant: listed },
    text: [head, ...lines, ...extra].join("\n"),
    slack: [`*${head}*`, ...slackLines, ...extra].join("\n"),
  };
}

async function sendWebhook(ch: Webhook, digest: Digest, markdown: string, pipeline: Pipeline, deps: Deps, secrets: string[]): Promise<string[]> {
  const url = deps.env[ch.url_env];
  if (!url) return [`webhook skipped: ${ch.url_env} not set`];
  if (!isHttpUrl(url)) return [`webhook skipped: ${ch.url_env} is not an http(s) URL`];
  secrets.push(url);
  const lines: string[] = [];
  const result = async (label: string, payload: Parameters<typeof postWebhook>[3]) => {
    const res = await postWebhook(deps.http, url, ch.format, payload);
    lines.push(res.status >= 200 && res.status < 300 ? `webhook ${ch.url_env}: ${label} sent (${ch.format})` : `webhook ${ch.url_env}: ${label} failed (HTTP ${res.status})`);
  };
  await result("digest", { json: digest, text: markdown, slack: truncate(markdownToSlack(markdown), SLACK_LIMIT, pointer(pipeline, digest)) });
  const instant = instantItems(digest, pipeline.notify.instant_above);
  if (instant.length) await result("instant alert", instantPayload(instant, digest));
  return lines;
}

async function sendIssue(ch: GithubIssue, digest: Digest, markdown: string, deps: Deps, secrets: string[]): Promise<string> {
  const token = deps.env.GITHUB_TOKEN;
  if (!token) return "github-issue skipped: GITHUB_TOKEN not set";
  secrets.push(token);
  const repo = ch.repo ?? deps.env.GITHUB_REPOSITORY;
  if (!repo) return "github-issue skipped: no repo in config and GITHUB_REPOSITORY not set";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return "github-issue skipped: repo must look like owner/name";
  const body = truncate(markdown, ISSUE_LIMIT, "(truncated, see the digest file for the rest)");
  const res = await deps.http.request({
    url: `https://api.github.com/repos/${repo}/issues`,
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "content-type": "application/json",
    },
    body: JSON.stringify({ title: `${digest.pipeline} digest ${digest.date}`, body, labels: ch.labels }),
  });
  if (res.status !== 201) return `github-issue ${repo}: failed (HTTP ${res.status})`;
  let link = "";
  try {
    const html = (JSON.parse(res.body) as { html_url?: unknown }).html_url;
    if (typeof html === "string" && html.startsWith("https://github.com/")) link = ` ${html}`;
  } catch {
    // A 201 without a readable body still created the issue.
  }
  return `github-issue ${repo}: created${link}`;
}

/** Sends the digest (and instant alerts for items >= notify.instant_above) to each channel. Returns one line per delivery. Never throws: failures become lines. */
export async function notify(digest: Digest, markdown: string, pipeline: Pipeline, deps: Deps): Promise<string[]> {
  const out: string[] = [];
  const secrets: string[] = [];
  for (const ch of pipeline.notify.channels) {
    try {
      if (ch.type === "stdout") {
        deps.stdout(markdown);
        out.push("stdout: printed digest");
      } else if (ch.type === "file") {
        out.push(`file: wrote ${writeInsideState(deps.stateDir, ch.path, markdown)}`);
      } else if (ch.type === "webhook") {
        out.push(...(await sendWebhook(ch, digest, markdown, pipeline, deps, secrets)));
      } else {
        out.push(await sendIssue(ch, digest, markdown, deps, secrets));
      }
    } catch (e) {
      out.push(`${ch.type}: failed (${e instanceof Error ? e.message : "unknown error"})`);
    }
  }
  // Last line of defence: error messages from the network layer can echo a URL.
  return out.map((line) => secrets.reduce((l, s) => l.split(s).join("***"), line));
}
