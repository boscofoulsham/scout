// STUB owned by builder "draft". Notifications: digest to channels, instant alerts above the threshold.
import type { Pipeline } from "../config/schema.ts";
import type { Digest, HttpClient } from "../types.ts";

/** Sends the digest (and instant alerts for items >= notify.instant_above) to each channel. Returns one line per delivery. Never throws: failures become lines. */
export async function notify(
  _digest: Digest,
  _markdown: string,
  _pipeline: Pipeline,
  _deps: { env: Record<string, string | undefined>; http: HttpClient; stateDir: string; stdout: (s: string) => void },
): Promise<string[]> {
  throw new Error("not implemented yet");
}
