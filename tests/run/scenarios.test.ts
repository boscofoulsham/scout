import { describe, expect, it } from "vitest";
import { runScenarios } from "../../evals/scenarios/run-scenarios.ts";

describe("run scenarios (evals/scenarios)", () => {
  it("passes every lookback, closed-role and cross-source case with no false closures", async () => {
    const report = await runScenarios();
    expect(report.failures).toEqual([]);
    expect(report.lookback.total).toBeGreaterThanOrEqual(6);
    expect(report.closedRole.total).toBeGreaterThanOrEqual(8);
    expect(report.crossSourceDedupe.total).toBeGreaterThanOrEqual(6);
    expect(report.lookback.passed).toBe(report.lookback.total);
    expect(report.closedRole.passed).toBe(report.closedRole.total);
    expect(report.crossSourceDedupe.passed).toBe(report.crossSourceDedupe.total);
    expect(report.closedRole.falseClosures).toBe(0);
  });
});
