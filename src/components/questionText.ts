/** Splits "Foo (Recommended)" into the label text and a recommended flag. */
export function splitRecommended(label: string): { text: string; recommended: boolean } {
  const m = /^(.*?)\s*\(recommended\)\s*$/i.exec(label);
  if (m && m[1]) return { text: m[1], recommended: true };
  return { text: label, recommended: false };
}

/** Footer hint for unanswered questions (1-based numbers). */
export function missingHint(unanswered: number[], many: boolean): string {
  if (unanswered.length === 0) return "";
  if (!many) return "Pick an answer to send";
  if (unanswered.length === 1) return `Answer question ${unanswered[0]} to send`;
  const head = unanswered.slice(0, -1).join(", ");
  return `Answer questions ${head} and ${unanswered[unanswered.length - 1]} to send`;
}
