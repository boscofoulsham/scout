// Short handles for leads, so commands like `scout approve 3f9a2c1` are easy to type.
// Canonical ids start with their source ("ashby:kestrel-health-demo:..."), so their first
// characters are shared by many leads; a hash prefix is not.

import { createHash } from "node:crypto";

export const SHORT_ID_LENGTH = 7;

export function shortId(id: string): string {
  return createHash("sha256").update(id).digest("hex").slice(0, SHORT_ID_LENGTH);
}
