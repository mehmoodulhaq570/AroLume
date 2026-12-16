/** Ring colour for a share of the context window: blue, then amber from 60%, red from 85%. */
export function ringTone(ratio: number): "ok" | "warn" | "full" {
  if (ratio >= 0.85) return "full";
  if (ratio >= 0.6) return "warn";
  return "ok";
}
