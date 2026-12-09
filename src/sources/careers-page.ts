// Careers-page fallback for companies with no supported ATS.
// Order of trust: schema.org JobPosting JSON-LD first, then anchors that look like job links.
// The page is untrusted HTML: it is scanned with bounded patterns, never rendered or executed.
import type { RawItem, RunContext, SourceResult } from "../types.ts";
import { decodeEntities, htmlToText, tidy } from "../util/text.ts";

const MAX_HTML_CHARS = 5_000_000;
const MAX_POSTINGS = 500;

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

function toIso(s: string): string | undefined {
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

function resolveUrl(href: string, base: string): string | undefined {
  try {
    const u = new URL(href, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return undefined;
    u.hash = "";
    return u.toString();
  } catch {
    return undefined;
  }
}

// ---- JSON-LD ------------------------------------------------------------------------------

function jsonLdBlocks(html: string): unknown[] {
  const out: unknown[] = [];
  const re = /<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi;
  for (const m of html.matchAll(re)) {
    try {
      out.push(JSON.parse((m[1] ?? "").trim()));
    } catch {
      // A malformed block is ignored; the rest of the page may still be fine.
    }
  }
  return out;
}

function isJobPosting(o: Json): boolean {
  return asList(o["@type"]).some((t) => t === "JobPosting");
}

/** JobPosting objects at the top level, in arrays, or inside @graph. */
function findJobPostings(block: unknown): Json[] {
  if (Array.isArray(block)) return block.flatMap(findJobPostings);
  if (!isObject(block)) return [];
  if (isJobPosting(block)) return [block];
  return findJobPostings(block["@graph"]);
}

function descriptionText(raw: string): string {
  // Many sites put escaped HTML ("&lt;p&gt;") in JSON-LD, so decode once before stripping tags.
  const html = raw.includes("<") ? raw : decodeEntities(raw);
  return htmlToText(html);
}

function placeName(v: unknown): string {
  if (typeof v === "string") return v.trim();
  return isObject(v) ? str(v["name"]) : "";
}

function locationOf(p: Json): string | undefined {
  const places = asList(p["jobLocation"])
    .map((loc) => {
      if (!isObject(loc)) return str(loc);
      const address = loc["address"];
      if (!isObject(address)) return str(address) || str(loc["name"]);
      return [str(address["addressLocality"]), str(address["addressRegion"]), placeName(address["addressCountry"])]
        .filter(Boolean)
        .join(", ");
    })
    .filter(Boolean);
  const applicants = asList(p["applicantLocationRequirements"]).map(placeName).filter(Boolean);
  const remote = str(p["jobLocationType"]).toUpperCase() === "TELECOMMUTE";
  if (remote) return `Remote${applicants.length ? ` (${applicants.join(", ")})` : ""}${places.length ? `; ${places.join("; ")}` : ""}`;
  const all = [...places, ...applicants];
  return all.length ? all.join("; ") : undefined;
}

function salaryOf(p: Json): string | undefined {
  const base = p["baseSalary"];
  if (!isObject(base)) return undefined;
  const currency = str(base["currency"]);
  const value = base["value"];
  const amount = (n: unknown) => (typeof n === "number" || typeof n === "string" ? String(n) : "");
  const lo = isObject(value) ? amount(value["minValue"]) : "";
  const hi = isObject(value) ? amount(value["maxValue"]) : "";
  const single = isObject(value) ? amount(value["value"]) : amount(value);
  const range = lo && hi ? `${lo}-${hi}` : single || lo || hi;
  const unit = isObject(value) ? str(value["unitText"]).toLowerCase() : "";
  if (!range) return undefined;
  return `${currency ? `${currency} ` : ""}${range}${unit ? ` per ${unit}` : ""}`;
}

function fromJobPosting(p: Json, meta: PageMeta): RawItem | undefined {
  const title = tidy(str(p["title"]) || str(p["name"]));
  if (!title) return undefined;
  const url = resolveUrl(str(p["url"]) || str(p["sameAs"]), meta.pageUrl) ?? meta.pageUrl;
  const salary = salaryOf(p);
  const body = descriptionText(str(p["description"]));
  const description = [body, salary ? `Salary: ${salary}` : ""].filter(Boolean).join("\n\n");
  const posted = str(p["datePosted"]);
  const postedAt = posted ? toIso(posted) : undefined;
  const identifier = isObject(p["identifier"]) ? str(p["identifier"]["value"]) : str(p["identifier"]);
  const location = locationOf(p);
  const employmentType = asList(p["employmentType"]).map(str).filter(Boolean).join(", ");
  return {
    sourceId: meta.sourceId,
    sourceType: "careers-page",
    ...(identifier ? { externalId: identifier } : {}),
    url,
    title,
    company: meta.company,
    ...(location ? { location } : {}),
    ...(description ? { description } : {}),
    ...(postedAt ? { postedAt } : {}),
    fetchedAt: meta.fetchedAt,
    ...(employmentType || salary
      ? { extra: { ...(employmentType ? { employmentType } : {}), ...(salary ? { compensation: salary } : {}) } }
      : {}),
  };
}

// ---- Anchor fallback ----------------------------------------------------------------------

const JOB_PATH = /\/(?:jobs?|careers?|positions?|vacancies|openings|roles?)\/[^/]+/i;
const NAV_ROOTS = new Set(["jobs", "job", "careers", "career", "positions", "vacancies", "openings", "roles", "apply"]);
const ATS_HOSTS = ["ashbyhq.com", "lever.co", "greenhouse.io", "workable.com", "teamtailor.com", "recruitee.com", "personio.de", "personio.com"];
const GENERIC_TEXT = /^(?:apply(?: now| here| today)?|view (?:role|job|details|position)|learn more|read more|details|more|see (?:role|job)|open role)\W*$/i;
const ASSET = /\.(?:png|jpe?g|gif|svg|webp|ico|css|js|woff2?|xml|json)$/i;

interface PageMeta {
  pageUrl: string;
  company: string;
  sourceId: string;
  fetchedAt: string;
}

function registrable(host: string): string {
  return host.split(".").slice(-2).join(".");
}

const isAtsHost = (host: string) => ATS_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));

function sameSiteOrAts(host: string, pageHost: string): boolean {
  return registrable(host) === registrable(pageHost) || isAtsHost(host);
}

function pathKey(u: URL): string {
  return u.pathname.replace(/\/+$/, "").toLowerCase();
}

/** "/jobs/senior-data-engineer-4411" -> "Senior Data Engineer", for links that only say "Apply". */
function titleFromSlug(u: URL): string {
  const last = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() ?? "");
  const words = last.split(/[-_]+/).filter(Boolean);
  while (words.length > 1 && /^(?:\d+|[0-9a-f]{6,})$/i.test(words[words.length - 1] ?? "")) words.pop();
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

function anchorPostings(html: string, meta: PageMeta): RawItem[] {
  const page = new URL(meta.pageUrl);
  const pagePath = pathKey(page);
  const best = new Map<string, { title: string; generic: boolean }>();

  for (const m of html.matchAll(/<a\b([^>]{0,2000})>([\s\S]{0,2000}?)<\/a\s*>/gi)) {
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[1] ?? "");
    const raw = href?.[1] ?? href?.[2] ?? href?.[3];
    if (!raw) continue;
    const resolved = resolveUrl(decodeEntities(raw.trim()), meta.pageUrl);
    if (!resolved) continue;
    const url = new URL(resolved);
    if (ASSET.test(url.pathname) || !sameSiteOrAts(url.hostname, page.hostname)) continue;

    const key = pathKey(url);
    const text = tidy(htmlToText(m[2] ?? "").replace(/\s+/g, " "));
    const root = key.split("/").filter(Boolean);
    const isNav = key === pagePath || (root.length === 1 && NAV_ROOTS.has(root[0] ?? "")) || key === "";
    // Hosted boards put the posting at /<board>/<id>, with no "jobs" in the path.
    const atsPosting = isAtsHost(url.hostname) && root.length >= 2;
    const looksLikeJob = JOB_PATH.test(url.pathname) || atsPosting || /\bapply\b/i.test(text);
    if (isNav || !looksLikeJob) continue;

    const generic = !text || GENERIC_TEXT.test(text);
    const title = generic ? titleFromSlug(url) : text.slice(0, 200);
    if (!title) continue;
    const prior = best.get(resolved);
    if (!prior || (prior.generic && !generic)) best.set(resolved, { title, generic });
    if (best.size >= MAX_POSTINGS) break;
  }

  return [...best].map(([url, { title }]) => ({
    sourceId: meta.sourceId,
    sourceType: "careers-page",
    url,
    title,
    company: meta.company,
    fetchedAt: meta.fetchedAt,
  }));
}

/** Pure parser used by fetchCareersPage. */
export function parseCareersHtml(
  html: string,
  meta: { pageUrl: string; company: string; sourceId: string; fetchedAt: string },
): RawItem[] {
  const text = html.slice(0, MAX_HTML_CHARS);
  const seen = new Set<string>();
  const postings: RawItem[] = [];
  for (const block of jsonLdBlocks(text)) {
    for (const p of findJobPostings(block)) {
      const item = fromJobPosting(p, meta);
      if (!item) continue;
      const key = `${item.url}\n${item.title}`;
      if (seen.has(key)) continue;
      seen.add(key);
      postings.push(item);
      if (postings.length >= MAX_POSTINGS) return postings;
    }
  }
  if (postings.length > 0) return postings;
  try {
    return anchorPostings(text, meta);
  } catch {
    // An unparseable pageUrl is the only way in; report no postings rather than throw.
    return [];
  }
}

/** Fetches a careers page and extracts postings (schema.org JobPosting JSON-LD first, then job-like links). */
export async function fetchCareersPage(
  url: string,
  company: string,
  opts: { ctx: RunContext; sourceId: string },
): Promise<SourceResult> {
  const warnings: string[] = [];
  const fail = (why: string): SourceResult => ({ items: [], signals: [], warnings: [`${opts.sourceId}: ${why}`] });
  try {
    const res = await opts.ctx.http.request({ url, headers: { accept: "text/html, application/xhtml+xml;q=0.9, */*;q=0.5" } });
    if (res.status !== 200) return fail(`${company} careers page ${url} answered HTTP ${res.status}`);
    const items = parseCareersHtml(res.body, {
      pageUrl: res.url || url,
      company,
      sourceId: opts.sourceId,
      fetchedAt: opts.ctx.now().toISOString(),
    });
    if (items.length === 0) warnings.push(`${opts.sourceId}: no job postings or job links found on ${url}`);
    return { items, signals: [], warnings };
  } catch (err) {
    return fail(`could not fetch ${url}: ${(err as Error).message}`);
  }
}
