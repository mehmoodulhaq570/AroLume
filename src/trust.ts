/** Folders the user said they trust. Claude Code skips its own trust question in the mode AroLume
 *  starts it in, and a project's settings can run commands (hooks) at start, so the app asks first. */
const granted = new Set<string>(); // covers this run when storage is blocked

const keyOf = (folder: string) => `ct.trusted:${folder.replace(/[\\/]+/g, "\\").replace(/\\$/, "").toLowerCase()}`;

export function isTrusted(folder: string): boolean {
  const key = keyOf(folder);
  if (granted.has(key)) return true;
  try {
    return localStorage.getItem(key) === "yes";
  } catch {
    return false;
  }
}

export function trustFolder(folder: string) {
  const key = keyOf(folder);
  granted.add(key);
  try {
    localStorage.setItem(key, "yes");
  } catch {
    /* asked again next time */
  }
}
