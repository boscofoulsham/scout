import { describe, expect, it } from "vitest";
import { allBoundsPass, checkGate, evaluate, loadBounds, pairCounts, pooledPairwise, ratio, type Metrics } from "../../evals/run.ts";

function metrics(overrides: Partial<Metrics> = {}): Metrics {
  return {
    split: "dev",
    cases: 4,
    fit_precision: 1,
    fit_recall: 1,
    label_accuracy: 1,
    extraction_accuracy: 1,
    extraction_by_field: {},
    dedupe_precision: 1,
    dedupe_recall: 1,
    copy_check_pass_rate: 1,
    lookback_correctness: 1,
    closed_role_detection: 1,
    closed_role_false_closures: 0,
    cross_source_dedupe: 1,
    confusion: {},
    per_pipeline: {},
    ...overrides,
  };
}

describe("ratio", () => {
  it("rounds to three places and is null with nothing to divide by", () => {
    expect(ratio(2, 3)).toBe(0.667);
    expect(ratio(0, 5)).toBe(0);
    expect(ratio(0, 0)).toBeNull();
  });
});

describe("pairCounts and pooledPairwise", () => {
  it("counts true positive, false positive and missed pairs", () => {
    // Gold: a1 a2 a3 together, b alone. Predicted: a1 a2 together, a3 with b.
    expect(pairCounts(["a", "a", "a", null], ["x", "x", "y", "y"])).toEqual({ tp: 1, fp: 1, fn: 2 });
  });

  it("micro-averages: a small pipeline with one bad pair weighs by its pairs, not its case count", () => {
    const big = { tp: 9, fp: 0, fn: 1 };
    const small = { tp: 0, fp: 1, fn: 0 };
    expect(pooledPairwise([big, small])).toEqual({ precision: 0.9, recall: 0.9 });
  });

  it("is not applicable when no pipeline has a pair to judge", () => {
    expect(pooledPairwise([{ tp: 0, fp: 0, fn: 0 }])).toEqual({ precision: null, recall: null });
    expect(pooledPairwise([])).toEqual({ precision: null, recall: null });
  });

  it("gives recall but no precision when gold pairs exist and none were predicted", () => {
    expect(pooledPairwise([pairCounts(["a", "a"], ["x", "y"])])).toEqual({ precision: null, recall: 0 });
  });
});

describe("checkGate", () => {
  it("passes and fails on min and max", () => {
    expect(checkGate(metrics({ fit_precision: 0.9 }), "fit_precision", { min: 0.8 })).toEqual({ value: 0.9, pass: true });
    expect(checkGate(metrics({ fit_precision: 0.7 }), "fit_precision", { min: 0.8 })).toEqual({ value: 0.7, pass: false });
    expect(checkGate(metrics({ closed_role_false_closures: 1 }), "closed_role_false_closures", { max: 0 }).pass).toBe(false);
  });

  it("fails a gated metric that is not applicable, and says why", () => {
    const r = checkGate(metrics({ copy_check_pass_rate: null }), "copy_check_pass_rate", { min: 0.95 });
    expect(r).toEqual({ value: null, pass: false, reason: "copy_check_pass_rate is not applicable on this split (nothing to measure), so its gate cannot pass" });
  });

  it("throws on a metric that does not exist", () => {
    expect(() => checkGate(metrics(), "nonsense", { min: 1 })).toThrow("unknown metric nonsense");
  });
});

describe("gates and regression floors", () => {
  it("names the floor, not the gate, when a floored metric has nothing to measure", () => {
    expect(checkGate(metrics({ cross_source_dedupe: null }), "cross_source_dedupe", { min: 1 }, "floor").reason).toBe(
      "cross_source_dedupe is not applicable on this split (nothing to measure), so its floor cannot pass",
    );
  });

  it("fails overall when a floor fails even though every gate passes", () => {
    const bounds = { gate: { fit_precision: { min: 0.8 } }, floor: { fit_precision: { min: 0.85 } } };
    expect(allBoundsPass(metrics({ fit_precision: 0.9 }), bounds)).toBe(true);
    expect(allBoundsPass(metrics({ fit_precision: 0.82 }), bounds)).toBe(false);
    expect(allBoundsPass(metrics({ fit_precision: 0.7 }), bounds)).toBe(false);
  });

  it("has floors only on real metrics, none weaker than the gate on the same metric", () => {
    const gates = loadBounds("gate");
    for (const [name, floor] of Object.entries(loadBounds("floor"))) {
      expect(checkGate(metrics(), name, floor, "floor")).toBeDefined();
      const gate = gates[name];
      if (gate?.min !== undefined) expect(floor.min).toBeGreaterThanOrEqual(gate.min);
    }
  });

  it("clears every gate and floor on the dev split", async () => {
    const { metrics: dev } = await evaluate("dev");
    expect(allBoundsPass(dev, { gate: loadBounds("gate"), floor: loadBounds("floor") })).toBe(true);
    expect(dev.cross_source_dedupe).toBe(1);
  });
});
