// Digest markdown. Everything fetched from the web (titles, companies, summaries, URLs) is untrusted:
// it is flattened to one line, stripped of dashes used as punctuation, and escaped so it cannot become
// a link, heading, HTML or comment. Control characters are stripped so the file is safe to cat in a
// terminal. Links are only made for http(s) URLs. Commands are only ever built from hex handles, never
// from fetched text, so pasting one into a shell cannot run anything else.
import { shortId, watchHandle } from "../util/id.ts";
import type { Digest, FollowUp, ReviewItem, WatchCompany } from "../types.ts";
import { clip, stripControls } from "../util/text.ts";

// Enough to stop fetched text forming links, images, HTML, code or emphasis; brackets and quotes stay readable.
const SPECIAL = /[\\`*_[\]<>|~]/g;

function flatten(s: string, max: number): string {
  return clip(
    stripControls(s)
      .replace(/\s+/g, " ")
      .replace(/\s[\u2013\u2014]\s/g, ", ")
      .replace(/[\u2013\u2014]/g, "-")
      .trim(),
    max,
  );
}

/** Escapes inline text. A leading list or number marker is escaped too, so a summary cannot start a list. */
export function escapeInline(s: string, max = 200): string {
  return flatten(s, max)
    .replace(SPECIAL, "\\$&")
    .replace(/^([-+#>]|\d+[.)])/, "\\$1");
}

/** Draft lines keep their punctuation (the human copies them), but cannot form links, HTML or code. */
function escapeDraftLine(line: string): string {
  return line.replace(/[\\`[\]<>]/g, "\\$&");
}

/**
 * An http(s) URL that is safe inside a markdown link and inside Slack's <url|label>: brackets,
 * backticks, angle brackets, "|" and whitespace are percent-encoded, so the URL cannot end the link
 * early or supply its own label. Anything else is undefined.
 */
export function safeUrl(raw: string): string | undefined {
  try {
    const u = new URL(stripControls(raw).trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return undefined;
    return u.href.replace(/[()`<>|\s]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
  } catch {
    return undefined;
  }
}

function quote(text: string): string[] {
  return stripControls(text)
    .split("\n")
    .map((l) => l.replace(/\u2014/g, "-").trim())
    .map((l) => (l ? `> ${escapeDraftLine(l)}` : ">"));
}


function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function itemSummary(d: Digest): string {
  const n = (k: string) => d.counts[k] ?? 0;
  return [
    n("newFits") && plural(n("newFits"), "new fit", "new fits"),
    n("newStretches") && plural(n("newStretches"), "stretch", "stretches"),
    n("warmNoRole") && plural(n("warmNoRole"), "warm company", "warm companies"),
    n("followUps") && `${plural(n("followUps"), "follow-up", "follow-ups")} due`,
    n("closed") && `${plural(n("closed"), "role", "roles")} closed`,
    n("nearMisses") && `${plural(n("nearMisses"), "near miss", "near misses")} logged`,
    n("pendingWatchlist") && plural(n("pendingWatchlist"), "watchlist proposal", "watchlist proposals"),
  ]
    .filter(Boolean)
    .join(", ");
}

const MAX_WARNINGS_SHOWN = 10;

/** A failed source must not look like a quiet day, so problems are in the digest itself, not only on stderr. */
function sourceProblems(warnings: string[]): string[] {
  if (warnings.length === 0) return [];
  const shown = warnings.slice(0, MAX_WARNINGS_SHOWN).map((w) => `- ${escapeInline(w, 300)}`);
  const rest = warnings.length - shown.length;
  return [
    "## Source problems",
    "",
    ...shown,
    ...(rest > 0 ? [`- and ${rest} more`] : []),
    "",
    "The full list is in the run output.",
    "",
  ];
}

// Friendly, non-overlapping run counts for an empty day. The raw keys overlap (nearMiss and nearMisses).
const EMPTY_DAY_COUNTS: [key: string, label: string][] = [
  ["fetched", "fetched"],
  ["new", "new"],
  ["merged", "merged as duplicates"],
  ["known", "already known"],
  ["duplicatesSkipped", "on the seen list"],
  ["closed", "closed"],
];

/** A warm company has no role to score, so it shows no "N/100"; its summary is the signal headline. */
function reviewItem(i: ReviewItem, withCommands: boolean, scored = true): string[] {
  const url = safeUrl(i.url);
  const score = scored ? ` · ${Math.round(i.score)}/100` : "";
  // Company leads use the company as their title; name it once.
  const who = i.title.trim().toLowerCase() === i.company.trim().toLowerCase() ? "" : `, ${escapeInline(i.company)}`;
  const head = `**${escapeInline(i.title)}**${who}${score}${url ? ` · [link](${url})` : ""}`;
  const lines = [head];
  if (i.summary) lines.push("", escapeInline(i.summary, 300));
  if (i.draft) lines.push("", ...quote(i.draft));
  if (withCommands) {
    const id = shortId(i.leadId);
    lines.push("", `\`scout approve ${id}\` · \`scout reject ${id}\``);
  }
  return lines;
}

function section(title: string, blocks: string[][]): string[] {
  return blocks.length ? [`## ${title}`, "", ...blocks.flatMap((b) => [...b, ""])] : [];
}

function followUp(f: FollowUp): string[] {
  return [
    `**${escapeInline(f.title)}**, ${escapeInline(f.company)} · ${escapeInline(f.stage)} · quiet for ${f.quietDays} days`,
    ...(f.draft ? ["", ...quote(f.draft)] : []),
  ];
}

function watchCompany(w: WatchCompany): string[] {
  const handle = watchHandle(w.name);
  const domain = w.domain ? ` (${escapeInline(w.domain, 80)})` : "";
  return [
    `**${escapeInline(w.name)}**${domain}`,
    ...(w.reason ? ["", escapeInline(w.reason, 300)] : []),
    "",
    `\`scout watchlist approve ${handle}\` · \`scout watchlist reject ${handle}\``,
  ];
}

/** The pipeline's own style rules, once, where the person is about to edit drafts. */
function beforeYouSend(notes: string[] | undefined): string[] {
  const shown = (notes ?? []).map((n) => escapeInline(n, 200).replace(/[.!?]+$/, "")).filter(Boolean);
  return shown.length ? [`Before you send: ${shown.join(". ")}.`, ""] : [];
}

function more(shown: number, total: number | undefined): string[] {
  return total !== undefined && total > shown ? [`${total - shown} more not shown (raise digest.max_items to see them).`, ""] : [];
}

export function renderDigestMarkdown(digest: Digest): string {
  const c = digest.counts;
  const lines = [`# ${escapeInline(digest.pipeline, 80)}: ${escapeInline(digest.date, 40)}`, ""];
  const items = itemSummary(digest);
  const problems = digest.warnings.length;
  const problemText = plural(problems, "source problem", "source problems");

  if (!items) {
    lines.push(problems ? `Nothing new today, but ${problemText}.` : "Nothing new today.", "");
    lines.push(...sourceProblems(digest.warnings));
    const counts = EMPTY_DAY_COUNTS.filter(([k]) => c[k] !== undefined).map(([k, label]) => `${c[k]} ${label}`).join(", ");
    if (counts) lines.push(`Counts: ${counts}`, "");
    return lines.join("\n").replace(/\u2014/g, "-").trimEnd() + "\n";
  }

  lines.push(problems ? `${items}, ${problemText}` : items, "");
  lines.push(...sourceProblems(digest.warnings));
  const hasDraft = (xs: ReviewItem[]) => xs.some((i) => i.draft);
  // The note goes above the first section that carries a draft, in the order the sections appear.
  let noteShown = false;
  const withNote = (draftSection: boolean, block: string[]): string[] => {
    if (!draftSection || noteShown || block.length === 0) return block;
    noteShown = true;
    return [...beforeYouSend(digest.styleNotes), ...block];
  };
  lines.push(
    ...withNote(hasDraft(digest.newFits), section("New fits", digest.newFits.map((i) => reviewItem(i, true)))),
    ...more(digest.newFits.length, c.newFits),
  );
  lines.push(
    ...withNote(hasDraft(digest.newStretches), section("Stretches", digest.newStretches.map((i) => reviewItem(i, true)))),
    ...more(digest.newStretches.length, c.newStretches),
  );
  lines.push(
    ...withNote(hasDraft(digest.warmNoRole), section("Warm, no role yet", digest.warmNoRole.map((i) => reviewItem(i, true, false)))),
    ...more(digest.warmNoRole.length, c.warmNoRole),
  );
  lines.push(
    ...withNote(digest.followUps.some((f) => f.draft), section("Follow-ups due", digest.followUps.map(followUp))),
    ...more(digest.followUps.length, c.followUps),
  );
  lines.push(...section("Near misses (logged, not for action)", digest.nearMisses.map((i) => reviewItem(i, false).filter((l) => !l.startsWith(">")))));
  lines.push(
    ...section(
      "Closed since last run",
      digest.closed.map((x) => [`**${escapeInline(x.title)}**, ${escapeInline(x.company)} · closed ${escapeInline(x.closedAt, 40)}`]),
    ),
  );
  lines.push(...section("Watchlist proposals (approve or reject with the command under each)", digest.pendingWatchlist.map(watchCompany)));
  return lines.join("\n").replace(/\u2014/g, "-").trimEnd() + "\n";
}
