import { useContext } from "react";
import { OpenFileContext } from "./OpenFile";
import type { Item, SubStep } from "../claude/useClaude";
import { Markdown } from "./Markdown";
import { DiffCounts, DiffView, diffCounts, patchHunks, relPath, toHunks } from "./DiffView";

export type Tool = Extract<Item, { kind: "tool" }>;

/** Tools that only look at things. Several in a row are shown as one line. */
export const LOOKUP_TOOLS = new Set(["Read", "Grep", "Glob", "LS", "WebSearch", "WebFetch"]);

const VERBS: Record<string, string> = {
  Read: "Read",
  Edit: "Edited",
  MultiEdit: "Edited",
  Write: "Wrote",
  Bash: "Ran",
  PowerShell: "Ran",
  Grep: "Searched",
  Glob: "Listed",
  LS: "Listed",
  WebSearch: "Searched the web for",
  WebFetch: "Opened",
  Task: "Agent",
  Agent: "Agent",
};

const baseName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

function filePath(t: Tool): string | null {
  const v = t.input?.file_path ?? t.input?.notebook_path;
  return typeof v === "string" ? v : null;
}

/** Short one-line summary of a tool call's input, e.g. the file path (relative to the project) or command. */
export function summary(t: Tool, cwd?: string | null): string {
  const i = t.input ?? {};
  const fp = filePath(t);
  if (fp) return relPath(fp, cwd);
  const v = i.command ?? i.pattern ?? i.url ?? i.query ?? i.description ?? i.prompt;
  if (typeof v === "string") return v.length > 120 ? v.slice(0, 120) + "…" : v;
  return "";
}

function meta(t: Tool, awaiting: boolean): string {
  if (awaiting) return "Waiting for you";
  if (t.status === "running") return "Running…";
  if (t.status === "error") return "Didn't work";
  if (t.status === "denied") return "Denied";
  if (!t.result) return "";
  const lines = t.result.split("\n").length;
  return lines > 1 ? `${lines} lines` : "";
}

const Dot = () => <span className="dot" aria-hidden="true" />;

/** One tool call. Click to see its output. Edit, MultiEdit and Write show a diff card. */
export function ToolRow({ tool, awaiting = false, cwd }: { tool: Tool; awaiting?: boolean; cwd?: string | null }) {
  // After the edit, Claude Code's own patch has the real line numbers; before it, show the diff from the input.
  const hunks = patchHunks(tool.patch) ?? toHunks(tool.name, tool.input);
  const showDiff = hunks && tool.status !== "denied" && tool.status !== "error";
  const cls = `tool tool-${awaiting ? "awaiting" : tool.status}`;
  const openFile = useContext(OpenFileContext);

  if (showDiff && hunks) {
    const fp = filePath(tool);
    const rel = fp ? relPath(fp, cwd) : "";
    const slash = Math.max(rel.lastIndexOf("/"), rel.lastIndexOf("\\"));
    const counts = diffCounts(hunks);
    return (
      <div className={`${cls} diff-card`}>
        <div className="diff-head">
          <Dot />
          <span className="tool-name">{VERBS[tool.name] ?? tool.name} {rel ? baseName(rel) : ""}</span>
          {slash > 0 ? <span className="diff-dir">{rel.slice(0, slash + 1)}</span> : null}
          <span className="tool-meta">
            {awaiting ? "Waiting for you" : tool.status === "running" ? "Running…" : <DiffCounts {...counts} />}
          </span>
          {rel && tool.status === "done" ? (
            <button className="open-link" onClick={() => openFile(rel.replace(/\\/g, "/"))} title="Open this file">Open ↗</button>
          ) : null}
        </div>
        <DiffView hunks={hunks} initial={8} />
      </div>
    );
  }

  const row = (
    <details className={cls}>
      <summary>
        <Dot />
        <span className="tool-name">{VERBS[tool.name] ?? tool.name}</span>
        <span className="tool-arg">{summary(tool, cwd)}</span>
        <span className="tool-meta">{meta(tool, awaiting)}</span>
      </summary>
      {tool.result ? <pre className="tool-out">{tool.result}</pre> : null}
      {tool.images?.map((src, n) => <img key={n} className="tool-img" src={src} alt={`Image ${n + 1} from ${summary(tool, cwd) || tool.name}`} />)}
    </details>
  );
  return tool.steps?.length ? <div className="tool-with-steps">{row}<SubSteps steps={tool.steps} cwd={cwd} /></div> : row;
}

const SHOWN_STEPS = 6;

/** What a helper agent did: one short line per tool call, newest last. Older ones fold away. */
/** First line of a message without markdown marks, for a one-line preview. */
export const plain = (md: string) =>
  (md.split("\n").find((l) => l.trim()) ?? "")
    .replace(/^\s*(?:[#>]+|[-*+]|\d+\.)\s*/, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .trim();

function SubSteps({ steps, cwd }: { steps: SubStep[]; cwd?: string | null }) {
  const hidden = Math.max(0, steps.length - SHOWN_STEPS);
  const line = (st: SubStep) =>
    st.text !== undefined ? (
      <li key={st.id} className="tool-done step-text">
        <details>
          <summary>
            <Dot />
            <span className="step-preview">{plain(st.text)}</span>
          </summary>
          <div className="step-body"><Markdown text={st.text} /></div>
        </details>
      </li>
    ) : (
    <li key={st.id} className={`tool-${st.status}`}>
      <Dot />
      <span className="tool-name">{VERBS[st.name] ?? st.name}</span>
      <span className="tool-arg">{summary({ kind: "tool", key: st.id, toolId: st.id, name: st.name, partialInput: "", input: st.input, status: st.status, result: null }, cwd)}</span>
    </li>
    );
  return (
    <div className="tool-steps" aria-label="Steps taken by the helper agent">
      {hidden ? (
        <details>
          <summary>{hidden} earlier step{hidden > 1 ? "s" : ""}</summary>
          <ul>{steps.slice(0, hidden).map(line)}</ul>
        </details>
      ) : null}
      <ul>{steps.slice(hidden).map(line)}</ul>
    </div>
  );
}

/** Two or more lookups in a row, shown as "Read demo.js · Searched hello". Click for the details. */
export function ToolGroup({ tools, cwd }: { tools: Tool[]; cwd?: string | null }) {
  const parts = tools.slice(0, 3).map((t) => {
    const fp = filePath(t);
    return { key: t.key, verb: VERBS[t.name] ?? t.name, arg: fp ? baseName(fp) : summary(t, cwd), mono: !fp };
  });
  const running = tools.some((t) => t.status === "running");
  const failed = tools.filter((t) => t.status === "error").length;
  return (
    <details className={`tool tool-group tool-${running ? "running" : "done"}`}>
      <summary>
        <Dot />
        <span className="group-parts">
          {parts.map((p, i) => (
            <span key={p.key}>
              {i > 0 ? <span className="sep"> · </span> : null}
              {p.verb} <span className={p.mono ? "tool-arg" : "strong"}>{p.arg}</span>
            </span>
          ))}
          {tools.length > 3 ? <span className="sep"> · +{tools.length - 3} more</span> : null}
        </span>
        <span className="tool-meta">{running ? "Running…" : failed ? `${failed} didn't work` : `${tools.length} steps`}</span>
      </summary>
      <div className="group-body">
        {tools.map((t) => (
          <ToolRow key={t.key} tool={t} cwd={cwd} />
        ))}
      </div>
    </details>
  );
}
