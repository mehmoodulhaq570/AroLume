/** Files with unsaved edits in any project, so closing the window can warn. Key: folder + path. */
const files = new Map<string, string>();

export function markUnsaved(cwd: string, path: string, on: boolean) {
  const key = `${cwd}\n${path}`;
  if (on) files.set(key, path);
  else files.delete(key);
}

/** Paths of files with unsaved edits, in the order they were first changed. With a folder: only that project's files. */
export const unsavedFiles = (folder?: string): string[] =>
  [...files.entries()].filter(([key]) => folder === undefined || key.startsWith(`${folder}\n`)).map(([, path]) => path);
