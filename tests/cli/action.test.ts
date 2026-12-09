import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

interface Step {
  name?: string;
  uses?: string;
  shell?: string;
  run?: string;
  env?: Record<string, string>;
  "working-directory"?: string;
}
interface Action {
  name: string;
  inputs: Record<string, { description: string; required?: boolean; default?: string }>;
  runs: { using: string; steps: Step[] };
}

const action = parse(readFileSync(new URL("../../action.yml", import.meta.url), "utf8")) as Action;

describe("action.yml", () => {
  it("declares the pipelines, state and args inputs", () => {
    expect(Object.keys(action.inputs).sort()).toEqual(["args", "pipelines", "state"]);
    expect(action.inputs.pipelines?.required).toBe(true);
    expect(action.inputs.state?.default).toBe("state");
    expect(action.inputs.args?.default).toBe("");
    for (const input of Object.values(action.inputs)) expect(input.description).toBeTruthy();
  });

  it("is a composite action with setup, install and run steps in that order", () => {
    expect(action.runs.using).toBe("composite");
    const { steps } = action.runs;
    expect(steps.map((s) => s.uses ?? s.name)).toEqual(["actions/setup-node@v7", "Install scout", "Run pipelines"]);
  });

  it("gives every run step a shell", () => {
    for (const step of action.runs.steps.filter((s) => s.run)) expect(step.shell).toBe("bash");
  });

  it("never puts a ${{ }} expression inside a run script", () => {
    for (const step of action.runs.steps.filter((s) => s.run)) expect(step.run).not.toContain("${{");
  });

  it("passes inputs to the script through env, not by interpolation", () => {
    const run = action.runs.steps.find((s) => s.name === "Run pipelines");
    expect(run?.env).toMatchObject({
      PIPELINES: "${{ inputs.pipelines }}",
      STATE: "${{ inputs.state }}",
      EXTRA: "${{ inputs.args }}",
    });
    expect(run?.run).toContain('"$STATE"');
  });

  it("installs from the action's own checkout without running install scripts", () => {
    const install = action.runs.steps.find((s) => s.name === "Install scout");
    expect(install?.["working-directory"]).toBe("${{ github.action_path }}");
    expect(install?.run).toContain("--ignore-scripts");
    expect(install?.run).toContain("--omit=dev");
  });
});
