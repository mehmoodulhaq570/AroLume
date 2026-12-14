/** A Claude Code login on this PC, from `list_accounts` (accounts.rs). */
export interface Account {
  /** Config folder, or "" for the default login. */
  id: string;
  dir: string;
  email: string | null;
  plan: string | null;
}

/** Last part of a folder path: "C:\Users\u\.claude-work" -> ".claude-work". */
const leaf = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

/** Short name for the chip: the part of the email before "@", else the folder name. */
export function accountName(a: Account): string {
  return a.email ? a.email.split("@")[0] : leaf(a.dir);
}

/** Chip text, for example "work · Max". */
export function accountChip(a: Account): string {
  return a.plan ? `${accountName(a)} · ${a.plan}` : accountName(a);
}

/** The project's saved choice, or the default when that folder is gone. */
export function currentAccount(accounts: Account[], id: string): Account | undefined {
  return accounts.find((a) => a.id === id) ?? accounts.find((a) => a.id === "");
}
