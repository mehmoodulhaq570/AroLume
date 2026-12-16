import { describe, expect, it } from "vitest";
import { savedContextTokens } from "./useClaude";

const reply = (usage: object, extra: object = {}) => ({ type: "assistant", message: { usage }, ...extra });

describe("savedContextTokens", () => {
  it("uses the last reply's input plus output", () => {
    const lines = [
      reply({ input_tokens: 10, cache_read_input_tokens: 1000, output_tokens: 50 }),
      { type: "user", message: { content: "next" } },
      reply({ input_tokens: 5, cache_creation_input_tokens: 200, cache_read_input_tokens: 3000, output_tokens: 40 }),
    ];
    expect(savedContextTokens(lines)).toBe(3245);
  });
  it("takes the size after a later /compact", () => {
    const lines = [reply({ input_tokens: 400_000, output_tokens: 100 }), { type: "system", subtype: "compact_boundary", compactMetadata: { postTokens: 21_000 } }];
    expect(savedContextTokens(lines)).toBe(21_000);
  });
  it("ignores helper-agent lines and empty chats", () => {
    expect(savedContextTokens([reply({ input_tokens: 9_999 }, { isSidechain: true })])).toBe(0);
    expect(savedContextTokens([])).toBe(0);
  });
});
