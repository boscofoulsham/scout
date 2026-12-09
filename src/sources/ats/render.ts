// Inverse of parseAtsResponse: renders RawItems as a board response body.
// Used for round-trip tests and to build the replay fixtures for the example pipelines.
import type { RawItem } from "../../types.ts";
import { renderAshby } from "./ashby.ts";
import type { BoardAts } from "./endpoints.ts";
import { renderGreenhouse } from "./greenhouse.ts";
import { renderLever } from "./lever.ts";
import { renderPersonio } from "./personio.ts";
import { renderRecruitee } from "./recruitee.ts";
import { renderTeamtailor } from "./teamtailor.ts";
import { renderWorkable } from "./workable.ts";

/**
 * Writes a body in the vendor's real format. Fields a vendor cannot carry are dropped: Personio builds
 * its own URLs from the id, and Workable keeps only the publication date.
 */
export function renderAtsResponse(type: BoardAts, board: string, items: RawItem[]): string {
  switch (type) {
    case "ashby":
      return renderAshby(items);
    case "lever":
      return renderLever(items);
    case "greenhouse":
      return renderGreenhouse(items);
    case "workable":
      return renderWorkable(board, items);
    case "teamtailor":
      return renderTeamtailor(board, items);
    case "recruitee":
      return renderRecruitee(items);
    case "personio":
      return renderPersonio(items);
  }
}
