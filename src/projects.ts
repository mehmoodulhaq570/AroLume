import type { Status } from "./claude/useClaude";

/** What the rail, banner and status bar need to know about one project. */
export interface ProjectSummary {
  status: Status;
  /** Permission questions waiting for the user. */
  pending: number;
  /** For the first waiting question, e.g. "Bash npm install". */
  pendingText: string | null;
  model: string | null;
  tokens: number;
}

/** Counts over all open projects, shown in the status bar. */
export interface Overview {
  working: number;
  needsYou: number;
  asleep: number;
  /** Memory of the app and the processes it started, in MB. Null until measured. */
  memoryMb: number | null;
}

export interface Project {
  id: string;
  folder: string;
}
