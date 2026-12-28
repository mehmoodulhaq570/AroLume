/** Names the user gave to chats, by session id. Kept by AroLume: Claude Code's own files are not changed. */
const KEY = "ct.chatNames";

export type ChatNames = Record<string, string>;

export function loadNames(): ChatNames {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string"));
  } catch {
    return {};
  }
}

/** Saves a name; an empty one goes back to the chat's first message. Returns all names. */
export function saveName(id: string, name: string): ChatNames {
  const names = loadNames(); // read again: another project may have saved one
  const clean = name.replace(/\s+/g, " ").trim().slice(0, 80);
  if (clean) names[id] = clean;
  else delete names[id];
  try {
    localStorage.setItem(KEY, JSON.stringify(names));
  } catch {
    /* kept until the app closes */
  }
  return names;
}

/** Ids of the chats whose given name holds the words typed in the search box. */
export function namesMatching(names: ChatNames, query: string): string[] {
  const q = query.replace(/\s+/g, " ").trim().toLowerCase();
  return q ? Object.keys(names).filter((id) => names[id].toLowerCase().includes(q)) : [];
}
