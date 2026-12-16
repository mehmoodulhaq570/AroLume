/** Line shown when a shell ends. Windows crash codes read better in hex (0xC000013A). */
export function exitText(shell: string, code: number | null | undefined): { text: string; crashed: boolean } {
  if (code === 0) return { text: `${shell} ended.`, crashed: false };
  if (code === null || code === undefined) return { text: `${shell} stopped.`, crashed: true };
  const shown = code > 0xffff ? `0x${code.toString(16).toUpperCase()}` : String(code);
  return { text: `${shell} stopped (exit code ${shown}).`, crashed: true };
}
