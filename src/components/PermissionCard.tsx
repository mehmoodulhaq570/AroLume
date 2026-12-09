import { useEffect, useRef, useState } from "react";
import { DiffCounts, DiffView, diffCounts, relPath, toHunks } from "./DiffView";
import type { PermissionDecision, PermissionRequest, PermissionSuggestion } from "../claude/useClaude";

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);

function title(req: PermissionRequest): string {
  if (req.toolName === "Bash" || req.toolName === "PowerShell") return "Allow Claude to run this command?";
  if (EDIT_TOOLS.has(req.toolName)) {
    const f = String(req.input.file_path ?? req.input.notebook_path ?? "");
    const name = f.split(/[\\/]/).filter(Boolean).pop();
    return name ? `Allow Claude to change ${name}?` : "Allow Claude to change this file?";
  }
  if (req.toolName === "WebFetch") return "Allow Claude to open this page?";
  return `Allow Claude to use ${req.displayName}?`;
}

const where = (dest: string | undefined) =>
  dest === "session" ? "this session" : dest === "userSettings" ? "everywhere" : "in this project";

/** Plain words for the CLI's suggested rule changes, used on the "always" button. */
export function suggestionLabel(suggestions: PermissionSuggestion[]): string | null {
  const parts: string[] = [];
  for (const s of suggestions) {
    if (s.type === "setMode" && s.mode === "acceptEdits") parts.push("Allow all edits this session");
    else if (s.type === "setMode") parts.push(`Switch to ${s.mode} mode`);
    else if (s.type === "addRules" && Array.isArray(s.rules)) {
      const rules = s.rules.map((r: { toolName: string; ruleContent?: string }) =>
        r.ruleContent ? `"${r.ruleContent}"` : r.toolName,
      );
      parts.push(`Always allow ${rules.join(", ")} ${where(s.destination)}`);
    } else if (s.type === "addDirectories" && Array.isArray(s.directories)) {
      const names = s.directories.map((d: string) => d.split(/[\\/]/).filter(Boolean).pop() ?? d);
      parts.push(`Allow access to ${names.join(", ")}`);
    }
  }
  return parts.length ? parts.join("; ") : null;
}

function Preview({ req, cwd }: { req: PermissionRequest; cwd: string | null }) {
  const i = req.input;
  if (typeof i.command === "string") {
    return (
      <>
        <pre className="perm-code">{i.command}</pre>
        {i.description ? <p className="perm-desc">{i.description}</p> : null}
      </>
    );
  }
  const hunks = toHunks(req.toolName, i);
  if (hunks) {
    return (
      <>
        <div className="perm-path">{relPath(String(i.file_path ?? ""), cwd)}</div>
        <DiffView hunks={hunks} initial={10} max={120} />
      </>
    );
  }
  if (typeof i.file_path === "string") return <div className="perm-path">{relPath(i.file_path, cwd)}</div>;
  if (typeof i.url === "string") return <div className="perm-path">{i.url}</div>;
  return <pre className="perm-code">{JSON.stringify(i, null, 2)}</pre>;
}

interface Props {
  req: PermissionRequest;
  onAnswer: (req: PermissionRequest, d: PermissionDecision) => void;
  cwd?: string | null;
}

/** Asks the user to allow or deny one tool call. Keys: 1 allow, 2 always, 3 deny. */
export function PermissionCard({ req, onAnswer, cwd = null }: Props) {
  const hunks = toHunks(req.toolName, req.input);
  const counts = hunks ? diffCounts(hunks) : null;
  const [reason, setReason] = useState("");
  const first = useRef<HTMLButtonElement>(null);
  const always = suggestionLabel(req.suggestions);

  useEffect(() => {
    first.current?.focus();
  }, [req.requestId]);

  const allow = () => onAnswer(req, { behavior: "allow" });
  const allowAlways = () => onAnswer(req, { behavior: "allow", always: true });
  const deny = () => onAnswer(req, { behavior: "deny", message: reason });

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    if (e.key === "1") allow();
    else if (e.key === "2" && always) allowAlways();
    else if (e.key === "3" || (e.key === "2" && !always)) deny();
    else return;
    e.preventDefault();
  };

  return (
    <div className="perm" role="group" aria-label="Permission request" onKeyDown={onKeyDown}>
      <div className="perm-title">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
        {title(req)}
        {counts ? <span className="perm-counts"><DiffCounts {...counts} /></span> : null}
      </div>
      <Preview req={req} cwd={cwd} />
      <div className="perm-actions">
        <button ref={first} className="perm-btn primary" onClick={allow}>
          Allow once<kbd>1</kbd>
        </button>
        {always ? (
          <button className="perm-btn wide" onClick={allowAlways} title={always}>
            {always}<kbd>2</kbd>
          </button>
        ) : null}
        <button className="perm-btn" onClick={deny}>
          Deny{reason.trim() ? " and tell Claude why" : ""}<kbd>{always ? 3 : 2}</kbd>
        </button>
        <label className="sr" htmlFor={`why-${req.requestId}`}>Reason for denying (optional)</label>
        <input
          id={`why-${req.requestId}`}
          className="perm-why"
          placeholder="Tell Claude why, then Enter to deny"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && reason.trim()) {
              e.preventDefault();
              deny();
            }
          }}
        />
      </div>
    </div>
  );
}
