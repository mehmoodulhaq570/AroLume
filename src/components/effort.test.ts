import { describe, expect, it } from "vitest";
import { toModels } from "../claude/useClaude";
import { effortArgs, effortLevels, effortOptions, fastOffText, modelInfo } from "./effort";

const models = toModels([
  { value: "default", displayName: "Default", supportsEffort: true, supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"], supportsFastMode: true },
  { value: "claude-opus-4-6", displayName: "Opus 4.6", supportsEffort: true, supportedEffortLevels: ["low", "medium", "high", "max"] },
  { value: "claude-haiku-4-5", displayName: "Haiku 4.5", supportsThinkingOff: true },
]);

describe("effort", () => {
  it("reads levels and fast mode from the CLI's model list", () => {
    expect(modelInfo(models, "")?.efforts).toEqual(["low", "medium", "high", "xhigh", "max"]);
    expect(modelInfo(models, "")?.fast).toBe(true);
    expect(modelInfo(models, "claude-opus-4-6")?.fast).toBe(false);
    expect(effortLevels(modelInfo(models, "claude-haiku-4-5"))).toEqual([]);
  });

  it("offers all levels before the list arrives, with Default first", () => {
    const opts = effortOptions(effortLevels(null));
    expect(opts.map((o) => o.value)).toEqual(["", "low", "medium", "high", "xhigh", "max"]);
    expect(opts[4].label).toBe("Extra high");
  });

  it("drops a level or fast mode the model does not take", () => {
    expect(effortArgs(modelInfo(models, ""), "xhigh", true)).toEqual({ effort: "xhigh", fast: true });
    expect(effortArgs(modelInfo(models, "claude-opus-4-6"), "xhigh", true)).toEqual({ effort: undefined, fast: false });
    expect(effortArgs(modelInfo(models, "claude-haiku-4-5"), "max", false)).toEqual({ effort: undefined, fast: false });
    expect(effortArgs(null, "", false)).toEqual({ effort: undefined, fast: false });
  });

  it("explains why fast mode is off", () => {
    expect(fastOffText(null)).toBeNull();
    expect(fastOffText({ state: "on", reason: "" })).toBeNull();
    expect(fastOffText({ state: "off", reason: "extra_usage_disabled" })).toMatch(/extra usage/);
    expect(fastOffText({ state: "off", reason: "some_reason" })).toMatch(/some reason/);
  });
});
