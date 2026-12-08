import type { Item } from "../claude/useClaude";

type Tool = Extract<Item, { kind: "tool" }>;

/** Short one-line summary of a tool call's input, e.g. the file path or command. */
function summary(t: Tool): string {
  const i = t.input ?? {};
  const v =
    i.file_path ?? i.notebook_path ?? i.command ?? i.pattern ?? i.url ?? i.query ?? i.description ?? i.prompt;
  if (typeof v === "string") return v.length > 120 ? v.slice(0, 120) + "…" : v;
  return "";
}

function meta(t: Tool, awaiting: boolean): string {
  if (awaiting) return "Waiting for you";
  if (t.status === "running") return "Running…";
  if (t.status === "error") return "Failed";
  if (t.status === "denied") return "Denied";
  if (!t.result) return "";
  const lines = t.result.split("\n").length;
  return lines > 1 ? `${lines} lines` : "";
}

/** One tool call. Click to see its output. Full cards and diffs come in step 3. */
export function ToolRow({ tool, awaiting = false }: { tool: Tool; awaiting?: boolean }) {
  return (
    <details className={`tool tool-${awaiting ? "awaiting" : tool.status}`}>
      <summary>
        <span className="dot" aria-hidden="true" />
        <span className="tool-name">{tool.name}</span>
        <span className="tool-arg">{summary(tool)}</span>
        <span className="tool-meta">{meta(tool, awaiting)}</span>
      </summary>
      {tool.result ? <pre className="tool-out">{tool.result}</pre> : null}
    </details>
  );
}
