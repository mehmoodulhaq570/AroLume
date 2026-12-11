import { describe, expect, it } from "vitest";
import { matchCommands, parseSlash, slashAt, withAppCommands } from "./slash";
import { toCommands } from "../claude/useClaude";
import { plain } from "./ToolRow";

const cmds = toCommands([
  { name: "compact", description: "Free up context by summarizing the conversation so far" },
  { name: "context", description: "Show current context usage" },
  { name: "clear", description: "Start a new session", aliases: ["reset", "new"] },
  { name: "ecc:code-review", description: "(ecc) Review code" },
  { name: "code-review", description: "Review the current diff", menuDescription: "Review the diff for bugs", aliases: ["review"] },
  { name: "doctor", description: "Health check" },
  { name: "__remote-workflow", description: "internal" },
]);

describe("slash commands", () => {
  it("leaves out terminal-only and internal commands, and prefers the short menu text", () => {
    expect(cmds.map((c) => c.name)).toEqual(["compact", "context", "clear", "ecc:code-review", "code-review"]);
    expect(cmds.find((c) => c.name === "code-review")?.description).toBe("Review the diff for bugs");
  });

  it("finds the / word only at the start of the message, before any space", () => {
    expect(slashAt("/co", 3)).toBe("co");
    expect(slashAt("/", 1)).toBe("");
    expect(slashAt("/compact now", 12)).toBeNull();
    expect(slashAt("see /co", 7)).toBeNull();
    expect(slashAt("/a/b", 4)).toBeNull();
  });

  it("ranks name matches first, built-ins before plugin commands", () => {
    expect(matchCommands(cmds, "co").map((c) => c.name)).toEqual(["compact", "context", "code-review", "ecc:code-review"]);
    expect(matchCommands(cmds, "reset").map((c) => c.name)).toEqual(["clear"]);
    expect(matchCommands(cmds, "usage").map((c) => c.name)).toEqual(["context"]);
    expect(matchCommands(cmds, "")).toHaveLength(5);
  });

  it("adds the app's own commands the CLI left out, so /resume is not matched to a plugin", () => {
    const all = withAppCommands([...cmds, { name: "ecc:resume-session", description: "(ecc) Resume", argumentHint: "", aliases: [] }]);
    expect(all.filter((c) => c.name === "clear")).toHaveLength(1);
    expect(matchCommands(all, "resume")[0].name).toBe("resume");
    expect(parseSlash("/resume", all)).toEqual({ name: "resume", args: "" });
  });

  it("parses a command and resolves aliases", () => {
    expect(parseSlash("/model  opus ", cmds)).toEqual({ name: "model", args: "opus" });
    expect(parseSlash("/new", cmds)).toEqual({ name: "clear", args: "" });
    expect(parseSlash("hello", cmds)).toBeNull();
  });

  it("makes a one-line preview of a helper's message without markdown marks", () => {
    expect(plain("\n  - **README.md**: a `test` [doc](x.md)\nmore")).toBe("README.md: a test doc");
    expect(plain("## Summary")).toBe("Summary");
    expect(plain("")).toBe("");
  });
});
