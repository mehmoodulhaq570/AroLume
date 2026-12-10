import { useEffect, useRef, useState } from "react";
import type { PermissionDecision, PermissionRequest } from "../claude/useClaude";
import { Markdown } from "./Markdown";

interface Props {
  req: PermissionRequest;
  onAnswer: (req: PermissionRequest, d: PermissionDecision) => void;
  /** Used when the request carries no plan text. */
  fallbackPlan?: string;
}

const setMode = (mode: string) => [{ type: "setMode", mode, destination: "session" }];

/** Claude's ExitPlanMode tool: shows the plan and lets the user approve it or ask for changes. */
export function PlanCard({ req, onAnswer, fallbackPlan = "" }: Props) {
  const plan = typeof req.input.plan === "string" && req.input.plan.trim() ? req.input.plan : fallbackPlan;
  const [feedback, setFeedback] = useState("");
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    first.current?.focus();
  }, [req.requestId]);

  // A bare note came back to Claude like a tool error and was ignored (it re-sent the same plan),
  // so say plainly that this is the user's change request.
  const keep = () =>
    onAnswer(req, {
      behavior: "deny",
      message: feedback.trim()
        ? `The user did not approve the plan yet and asked for this change: ${feedback.trim()}\nUpdate the plan to include it, then present the revised plan.`
        : "The user wants to keep planning. Ask what they want changed.",
    });

  return (
    <div className="perm" role="group" aria-label="Plan from Claude">
      <div className="perm-title">Claude has a plan</div>
      <div className="plan-body">{plan ? <Markdown text={plan} /> : <p className="muted">No plan text was sent.</p>}</div>
      <div className="perm-actions">
        <button ref={first} className="perm-btn primary" onClick={() => onAnswer(req, { behavior: "allow", permissions: setMode("default") })}>
          Approve, ask before edits
        </button>
        <button className="perm-btn" onClick={() => onAnswer(req, { behavior: "allow", permissions: setMode("acceptEdits") })}>
          Approve, accept edits
        </button>
        <button className="perm-btn" onClick={keep}>
          Keep planning{feedback.trim() ? " with my note" : ""}
        </button>
        <label className="sr" htmlFor={`plan-${req.requestId}`}>Note for Claude (optional)</label>
        <input
          id={`plan-${req.requestId}`}
          className="perm-why"
          placeholder="Optional: what should change in the plan? Enter to send"
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && feedback.trim()) {
              e.preventDefault();
              keep();
            }
          }}
        />
      </div>
    </div>
  );
}
