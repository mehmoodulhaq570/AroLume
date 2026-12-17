import { describe, expect, it } from "vitest";
import { toModels } from "../claude/useClaude";
import { effortArgs, effortLevels, effortOptions, fastOffText, modelInfo, slashEffort, slashFast } from "./effort";

describe("/effort and /fast", () => {
  const levels = ["low", "medium", "high", "xhigh", "max"];
  it("parses /effort", () => {
    expect(slashEffort("high", levels, "")).toEqual({ effort: "high" });
    expect(slashEffort(" MAX ", levels, "")).toEqual({ effort: "max" });
    expect(slashEffort("extra high", levels, "")).toEqual({ effort: "xhigh" });
    expect(slashEffort("default", levels, "high")).toEqual({ effort: "" });
    expect(slashEffort("", levels, "high")).toMatchObject({ tone: "info", text: expect.stringContaining("Effort is High") });
    expect(slashEffort("turbo", levels, "")).toMatchObject({ tone: "error", text: expect.stringContaining("default, low, medium") });
    expect(slashEffort("max", ["low", "high"], "")).toMatchObject({ tone: "error" });
    expect(slashEffort("high", [], "")).toMatchObject({ tone: "error", text: "This model has no effort setting." });
  });
  it("parses /fast", () => {
    expect(slashFast("", false, true, null)).toEqual({ on: true });
    expect(slashFast("", true, true, null)).toEqual({ on: false });
    expect(slashFast("on", true, true, null)).toEqual({ on: true });
    expect(slashFast("OFF", true, true, null)).toEqual({ on: false });
    expect(slashFast("maybe", false, true, null)).toMatchObject({ tone: "error" });
    expect(slashFast("on", false, false, null)).toMatchObject({ text: "This model has no fast mode." });
    expect(slashFast("on", false, true, { state: "off", reason: "extra_usage_disabled" })).toMatchObject({ tone: "error", text: expect.stringContaining("extra usage") });
    expect(slashFast("off", true, true, { state: "off", reason: "extra_usage_disabled" })).toEqual({ on: false });
    expect(slashFast("on", false, true, { state: "off", reason: "" })).toEqual({ on: true });
  });
});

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
