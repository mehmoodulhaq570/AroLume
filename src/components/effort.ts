import type { ModelInfo } from "../claude/useClaude";

/** Used until the CLI sends its model list. */
const ALL_LEVELS = ["low", "medium", "high", "xhigh", "max"];

const LEVELS: Record<string, { label: string; description: string }> = {
  low: { label: "Low", description: "Fastest, fewest tokens. Small, clear tasks." },
  medium: { label: "Medium", description: "Quicker answers, less thinking." },
  high: { label: "High", description: "Good balance for everyday work." },
  xhigh: { label: "Extra high", description: "Thinks longer on hard problems." },
  max: { label: "Max", description: "Most thinking. Slowest, uses the most tokens." },
};

export const effortLabel = (e: string) => LEVELS[e]?.label ?? (e ? e : "Default");

/** The picked model's entry ("" = the CLI's default model), or null when the list is not there yet. */
export function modelInfo(models: ModelInfo[], pick: string): ModelInfo | null {
  return models.find((m) => m.value === pick) ?? null;
}

/** Effort levels the model takes. Empty means the model has no effort setting, so the chip hides. */
export function effortLevels(info: ModelInfo | null): string[] {
  return info ? info.efforts : ALL_LEVELS;
}

/** Menu options: "Default" (no --effort, the CLI's own setting) and the model's levels. */
export function effortOptions(levels: string[]) {
  return [
    { value: "", label: "Default", description: "Claude Code's own setting." },
    ...levels.map((e) => ({ value: e, label: effortLabel(e), description: LEVELS[e]?.description })),
  ];
}

/** What to start the CLI with: a level the model does not take is left out, as is fast mode on a model without it. */
export function effortArgs(info: ModelInfo | null, effort: string, fast: boolean): { effort?: string; fast: boolean } {
  return {
    effort: effort && effortLevels(info).includes(effort) ? effort : undefined,
    fast: fast && (info ? info.fast : true),
  };
}

type Note = { text: string; tone: "info" | "error" };

/** "/effort [level]": the level to set ("" = Default), or a note to show instead. */
export function slashEffort(args: string, levels: string[], current: string): { effort: string } | Note {
  const a = args.trim().toLowerCase().replace(/[\s_-]+/g, "");
  const choices = ["default", ...levels].join(", ");
  if (!levels.length) return { text: "This model has no effort setting.", tone: "error" };
  if (!a) return { text: `Effort is ${effortLabel(levels.includes(current) ? current : "")}. Use /effort with one of: ${choices}.`, tone: "info" };
  if (a === "default" || a === "auto") return { effort: "" };
  const level = a === "extrahigh" ? "xhigh" : a;
  if (levels.includes(level)) return { effort: level };
  return { text: `Unknown effort "${args.trim()}". Use one of: ${choices}.`, tone: "error" };
}

/** "/fast [on|off]": the state to set (no argument toggles), or a note to show instead. */
export function slashFast(args: string, current: boolean, available: boolean, fm: { state: string; reason: string } | null): { on: boolean } | Note {
  const a = args.trim().toLowerCase();
  if (!available) return { text: "This model has no fast mode.", tone: "error" };
  const on = a === "" ? !current : ["on", "true", "1", "yes"].includes(a) ? true : ["off", "false", "0", "no"].includes(a) ? false : null;
  if (on === null) return { text: `Unknown value "${args.trim()}". Use /fast, /fast on or /fast off.`, tone: "error" };
  // The CLI said why fast mode can't run (for example extra usage is off): say so instead of turning it on.
  if (on && fm && fm.state !== "on" && fm.reason) return { text: `Fast mode: ${fastOffText(fm)}`, tone: "error" };
  return { on };
}

/** Why the CLI kept fast mode off, in plain words; null when it is on or not known. */
export function fastOffText(fm: { state: string; reason: string } | null): string | null {
  if (!fm || fm.state === "on") return null;
  switch (fm.reason) {
    case "extra_usage_disabled":
      return "Not available: extra usage is turned off for this account.";
    case "":
      return "Claude Code kept fast mode off.";
    default:
      return `Claude Code kept fast mode off (${fm.reason.replace(/_/g, " ")}).`;
  }
}
