import { describe, expect, it } from "vitest";
import { BOARD_ATS } from "../../src/sources/ats/endpoints.ts";
import { isValidBoard } from "../../src/watchlist/shape.ts";
import { VALID_BODY, fixture } from "./helpers.ts";

const res = (body: string, status = 200) => ({ status, headers: {}, body, url: "https://x.example/" });

describe("isValidBoard", () => {
  it.each(BOARD_ATS)("accepts a minimal %s board and rejects an HTML error page and a 404", (ats) => {
    expect(isValidBoard(ats, res(VALID_BODY[ats]))).toBe(true);
    expect(isValidBoard(ats, res(fixture("error-page.html")))).toBe(false);
    expect(isValidBoard(ats, res(VALID_BODY[ats], 404))).toBe(false);
    expect(isValidBoard(ats, res(""))).toBe(false);
  });

  it("accepts an empty board: a company may have no open roles", () => {
    expect(isValidBoard("greenhouse", res('{"jobs":[]}'))).toBe(true);
    expect(isValidBoard("lever", res("[]"))).toBe(true);
  });

  it("does not take one vendor's shape for another's", () => {
    expect(isValidBoard("lever", res(VALID_BODY.ashby))).toBe(false);
    expect(isValidBoard("recruitee", res(VALID_BODY.greenhouse))).toBe(false);
    expect(isValidBoard("teamtailor", res(VALID_BODY.personio))).toBe(false);
    expect(isValidBoard("personio", res(VALID_BODY.teamtailor))).toBe(false);
  });

  it("reads XML roots past a BOM, declaration and comment", () => {
    expect(isValidBoard("personio", res("﻿<?xml version='1.0'?>\n<!-- feed -->\n<workzag-jobs></workzag-jobs>"))).toBe(true);
  });
});
