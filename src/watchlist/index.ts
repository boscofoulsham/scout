// ATS auto-discovery and signal-driven watchlist proposals.
// Guessing ATS slugs by hand 404s and misses roles, so evidence (links, embeds) comes first and
// every board, detected or guessed, is verified against the vendor's own endpoint before it is kept.
export { detectAll, detectAts, normaliseBoardId } from "./detect.ts";
export type { Detected } from "./detect.ts";
export { discoverBoard, discoverWithTrace, domainCandidates, slugGuesses } from "./discover.ts";
export type { Discovery, DiscoverOptions } from "./discover.ts";
export { proposeFromSignals } from "./propose.ts";
export type { Matcher } from "./propose.ts";
export { syncWatchlist } from "./sync.ts";
