/** One plan limit from the CLI's `get_usage` answer. */
export interface Limit {
  label: string;
  left: number;
  resetsAt: string;
}

const WINDOWS = [
  ["five_hour", "5-hour limit"],
  ["seven_day", "Weekly limit"],
] as const;

/** Empty when the account has no plan limits (API key) or the CLI sends none. */
export function toLimits(answer: any): Limit[] {
  return WINDOWS.flatMap(([key, label]) => {
    const w = answer?.rate_limits?.[key];
    if (typeof w?.utilization !== "number") return [];
    const left = Math.round(Math.min(100, Math.max(0, 100 - w.utilization)));
    return [{ label, left, resetsAt: String(w.resets_at ?? "") }];
  });
}
