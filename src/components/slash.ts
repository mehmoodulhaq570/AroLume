import type { SlashCommand } from "../claude/useClaude";

/** The /word being typed, when the message starts with it and the caret is still inside it. */
export function slashAt(text: string, caret: number): string | null {
  const m = /^\/([^\s/]*)$/.exec(text.slice(0, caret));
  return m ? m[1] : null;
}

/** Commands matching what was typed after the /: name starts with it first, then alias, then name or description contains it. */
export function matchCommands(commands: SlashCommand[], query: string, max = 50): SlashCommand[] {
  const q = query.toLowerCase();
  const scored: [number, SlashCommand][] = [];
  for (const c of commands) {
    const name = c.name.toLowerCase();
    // Plugin commands ("ecc:plan") also match on the part after the colon.
    const short = name.slice(name.indexOf(":") + 1);
    let score = -1;
    if (name.startsWith(q)) score = 0;
    else if (short.startsWith(q)) score = 1;
    else if (c.aliases.some((a) => a.toLowerCase().startsWith(q))) score = 2;
    else if (name.includes(q)) score = 3;
    else if (q.length > 2 && c.description.toLowerCase().includes(q)) score = 4;
    if (score >= 0) scored.push([score, c]);
  }
  // Built-in commands (no colon) before plugin ones, then shorter names first.
  scored.sort((a, b) => a[0] - b[0] || Number(a[1].name.includes(":")) - Number(b[1].name.includes(":")) || a[1].name.length - b[1].name.length || a[1].name.localeCompare(b[1].name));
  return scored.slice(0, max).map((x) => x[1]);
}

/** Split "/model opus" into the command name, with aliases resolved, and its arguments. */
export function parseSlash(text: string, commands: SlashCommand[]): { name: string; args: string } | null {
  const m = /^\/(\S+)\s*([\s\S]*)$/.exec(text.trim());
  if (!m) return null;
  const typed = m[1].toLowerCase();
  const known = commands.find((c) => c.name.toLowerCase() === typed || c.aliases.some((a) => a.toLowerCase() === typed));
  return { name: known?.name ?? typed, args: m[2].trim() };
}
