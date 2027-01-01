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

/** Puts a project at position `to` in the rail. Returns the same list when nothing moves. */
export function moveProject(list: Project[], id: string, to: number): Project[] {
  const from = list.findIndex((p) => p.id === id);
  if (from < 0 || to < 0 || to >= list.length || from === to) return list;
  const next = list.filter((p) => p.id !== id);
  next.splice(to, 0, list[from]);
  return next;
}

/** Projects that closing the window would stop in the middle of something. */
export function workingProjects(projects: Project[], summaries: Record<string, ProjectSummary>): Project[] {
  return projects.filter((p) => summaries[p.id]?.status === "busy" || (summaries[p.id]?.pending ?? 0) > 0);
}

/** What closing a project does, for the confirm box. */
export function closeText(s: ProjectSummary | undefined): string {
  const after = "You can open the chat again later with /resume.";
  if (s?.pending) return `Claude is waiting for your permission. Closing stops this session. ${after}`;
  if (s?.status === "busy") return `Claude is still working. Closing stops it in the middle of the task. ${after}`;
  return `This stops the Claude session for this project. ${after}`;
}
