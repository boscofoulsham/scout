// Does a fetched page list jobs itself? Evidence for the "careers-page" fallback.

const MAX_SCAN_CHARS = 1_000_000;
const MIN_JOB_LINKS = 3;

/** Walks parsed JSON-LD looking for a JobPosting node. Depth-limited: the input is untrusted. */
function hasJobPosting(node: unknown, depth = 0): boolean {
  if (depth > 6 || node === null || typeof node !== "object") return false;
  if (Array.isArray(node)) return node.some((n) => hasJobPosting(n, depth + 1));
  const rec = node as Record<string, unknown>;
  const type = rec["@type"];
  if (type === "JobPosting" || (Array.isArray(type) && type.includes("JobPosting"))) return true;
  return Object.values(rec).some((v) => hasJobPosting(v, depth + 1));
}

export function hasJobPostingJsonLd(html: string): boolean {
  const re = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi;
  for (const m of html.slice(0, MAX_SCAN_CHARS).matchAll(re)) {
    try {
      if (hasJobPosting(JSON.parse(m[1] ?? ""))) return true;
    } catch {
      // Broken JSON-LD is common; it simply is not evidence.
    }
  }
  return false;
}

/** A link into a job: /jobs/<something>, /careers/<something>, /positions/<something> and similar. */
const JOB_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:jobs?|careers?|positions?|openings?|vacancies|roles)\/[^/?#]+/i;

export function countJobLinks(html: string): number {
  const hrefs = new Set<string>();
  for (const m of html.slice(0, MAX_SCAN_CHARS).matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"'#]+)["']/gi)) {
    const href = (m[1] ?? "").trim();
    const path = /^https?:\/\/[^/]+(\/.*)?$/i.exec(href)?.[1] ?? (href.startsWith("/") ? href : "");
    if (JOB_PATH.test(path)) hrefs.add(path.split("?")[0] ?? path);
  }
  return hrefs.size;
}

/** True when the page carries JobPosting JSON-LD or several distinct job-like links. */
export function looksLikeJobList(html: string): boolean {
  return hasJobPostingJsonLd(html) || countJobLinks(html) >= MIN_JOB_LINKS;
}
