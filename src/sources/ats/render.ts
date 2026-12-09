// STUB owned by builder "ats". Inverse of parseAtsResponse: renders RawItems as a board response body.
// Used for round-trip tests and to build the replay fixtures for the example pipelines.
import type { RawItem } from "../../types.ts";
import type { BoardAts } from "./endpoints.ts";

export function renderAtsResponse(_type: BoardAts, _board: string, _items: RawItem[]): string {
  throw new Error("not implemented yet");
}
