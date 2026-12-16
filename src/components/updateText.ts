/** Download progress as a whole percent, or null when the size is unknown. */
export function percent(got: number, total: number): number | null {
  if (!total || total <= 0) return null;
  return Math.min(100, Math.max(0, Math.floor((got / total) * 100)));
}
