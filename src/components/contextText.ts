/** Used until the CLI reports the model's real window after the first turn. */
export const CONTEXT_MAX = 200_000;

/** The window to show: the real one when known; before that 200k, or 1M once the chat is already bigger. */
export const contextMax = (tokens: number, window: number) => window || (tokens > CONTEXT_MAX ? 1_000_000 : CONTEXT_MAX);

/** Ring colour for a share of the context window: blue, then amber from 60%, red from 85%. */
export function ringTone(ratio: number): "ok" | "warn" | "full" {
  if (ratio >= 0.85) return "full";
  if (ratio >= 0.6) return "warn";
  return "ok";
}
