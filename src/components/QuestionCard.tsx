import { useEffect, useRef, useState } from "react";
import type { PermissionDecision, PermissionRequest } from "../claude/useClaude";

interface Option {
  label: string;
  description?: string;
}
interface Question {
  question: string;
  header?: string;
  multiSelect?: boolean;
  options: Option[];
}

interface Props {
  req: PermissionRequest;
  onAnswer: (req: PermissionRequest, d: PermissionDecision) => void;
}

/** Claude's AskUserQuestion tool. Answers go back in `updatedInput.answers`, keyed by question text. */
export function QuestionCard({ req, onAnswer }: Props) {
  const questions: Question[] = Array.isArray(req.input.questions) ? req.input.questions : [];
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    first.current?.focus();
  }, [req.requestId]);

  const choose = (q: Question, label: string) =>
    setPicked((p) => {
      const cur = p[q.question] ?? [];
      if (q.multiSelect) return { ...p, [q.question]: cur.includes(label) ? cur.filter((l) => l !== label) : [...cur, label] };
      return { ...p, [q.question]: [label] };
    });

  /** The final answer text for one question: chosen labels plus any typed text. */
  const answerFor = (q: Question): string => {
    const parts = [...(picked[q.question] ?? [])];
    const extra = (other[q.question] ?? "").trim();
    if (extra) parts.push(extra);
    return parts.join(", ");
  };

  const complete = questions.length > 0 && questions.every((q) => answerFor(q) !== "");

  const submit = () => {
    if (!complete) return;
    const answers: Record<string, string> = {};
    for (const q of questions) answers[q.question] = answerFor(q);
    onAnswer(req, { behavior: "allow", input: { ...req.input, answers } });
  };

  const skip = () => onAnswer(req, { behavior: "deny", message: "The user chose not to answer. Continue with your best judgment or ask in plain text." });

  return (
    <div className="perm" role="group" aria-label="Question from Claude">
      <div className="perm-title">Claude has a question</div>
      {questions.map((q, qi) => (
        <fieldset className="ask" key={q.question}>
          <legend className="ask-q">
            {q.header ? <span className="ask-tag">{q.header}</span> : null}
            {q.question}
            {q.multiSelect ? <span className="ask-multi">Pick one or more</span> : null}
          </legend>
          <div className="ask-options">
            {q.options.map((o, oi) => {
              const on = (picked[q.question] ?? []).includes(o.label);
              return (
                <button
                  key={o.label}
                  ref={qi === 0 && oi === 0 ? first : undefined}
                  type="button"
                  className={`ask-opt${on ? " on" : ""}`}
                  role={q.multiSelect ? "checkbox" : "radio"}
                  aria-checked={on}
                  onClick={() => choose(q, o.label)}
                >
                  <span className="ask-label">{o.label}</span>
                  {o.description ? <span className="ask-desc">{o.description}</span> : null}
                </button>
              );
            })}
          </div>
          <input
            className="perm-why"
            aria-label={`Other answer for: ${q.question}`}
            placeholder="Or type your own answer"
            value={other[q.question] ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              setOther((o) => ({ ...o, [q.question]: v }));
              // A typed answer replaces a single choice.
              if (v && !q.multiSelect) setPicked((p) => ({ ...p, [q.question]: [] }));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submit();
              }
            }}
          />
        </fieldset>
      ))}
      <div className="perm-actions">
        <button className="perm-btn primary" disabled={!complete} onClick={submit}>
          Send answer
        </button>
        <button className="perm-btn" onClick={skip}>
          Skip
        </button>
      </div>
    </div>
  );
}
