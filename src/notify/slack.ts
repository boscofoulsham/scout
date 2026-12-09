// Digest markdown to Slack mrkdwn: bold, links and headings differ, and Slack treats & < > as syntax.
import { safeUrl } from "../digest/render.ts";

// An escaped character or a link. Escapes are matched as tokens of their own, so a link can never
// start at an escaped "\[" from fetched text and swallow the rest of the line into its label.
const ESCAPE_OR_LINK = /\\.|\[((?:\\.|[^\]\\])*)\]\((https?:\/\/[^)\s]*)\)/g;

function unescapeMarkdown(s: string): string {
  return s.replace(/\\([\\`*_[\]()<>#|~!&+.-])/g, "$1");
}

function slackText(s: string): string {
  return unescapeMarkdown(s.replace(/\*\*(.+?)\*\*/g, "\ue000$1\ue000"))
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\ue000/g, "*");
}

function convertLine(line: string): string {
  const quoted = line.startsWith("> ") || line === ">";
  const body = quoted ? line.slice(1).trimStart() : line;
  const heading = /^#{1,6}\s+(.*)$/.exec(body);
  const source = heading ? (heading[1] ?? "") : body;
  let out = "";
  let last = 0;
  for (const m of source.matchAll(ESCAPE_OR_LINK)) {
    if (m[2] === undefined) continue; // an escape: left in place for slackText
    out += slackText(source.slice(last, m.index));
    const label = unescapeMarkdown(m[1] ?? "").replace(/[|<>]/g, "");
    // The digest already makes URLs safe; this keeps a stray "|" or ">" from spoofing a label anyway.
    const url = safeUrl(m[2] ?? "");
    out += url ? `<${url}|${label}>` : slackText(label);
    last = (m.index ?? 0) + m[0].length;
  }
  out += slackText(source.slice(last));
  if (heading) out = `*${out.replace(/\*/g, "")}*`;
  return quoted ? `> ${out}` : out;
}

export function markdownToSlack(markdown: string): string {
  return markdown.split("\n").map(convertLine).join("\n");
}

/** Cuts to max characters (never mid surrogate pair) and appends a pointer to the full digest. */
export function truncate(text: string, max: number, pointer: string): string {
  if (text.length <= max) return text;
  const room = Math.max(0, max - pointer.length - 2);
  let cut = text.slice(0, room);
  if (/[\ud800-\udbff]$/.test(cut)) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}\n${pointer}`;
}
