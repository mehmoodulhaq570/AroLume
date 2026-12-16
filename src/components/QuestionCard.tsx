import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { PermissionDecision, PermissionRequest } from "../claude/useClaude";
import { missingHint, splitRecommended } from "./questionText";

interface Option {
  label: string;
  description?: string;
  preview?: string;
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

const Pen = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
);

const Tick = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

/** Claude's AskUserQuestion tool. Answers go back in `updatedInput.answers`, keyed by question text. */
export function QuestionCard({ req, onAnswer }: Props) {
  const questions: Question[] = Array.isArray(req.input.questions) ? req.input.questions : [];
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const first = useRef<HTMLButtonElement>(null);
  const otherRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    first.current?.focus();
  }, [req.requestId]);

  const choose = (q: Question, label: string) => {
    setPicked((p) => {
      const cur = p[q.question] ?? [];
      if (q.multiSelect) return { ...p, [q.question]: cur.includes(label) ? cur.filter((l) => l !== label) : [...cur, label] };
      return { ...p, [q.question]: [label] };
    });
    // A single choice replaces typed text.
    if (!q.multiSelect) setOther((o) => ({ ...o, [q.question]: "" }));
  };

  /** The final answer text for one question: chosen labels plus any typed text. */
  const answerFor = (q: Question): string => {
    const parts = [...(picked[q.question] ?? [])];
    const extra = (other[q.question] ?? "").trim();
    if (extra) parts.push(extra);
    return parts.join(", ");
  };

  const unanswered = questions.map((q, i) => (answerFor(q) === "" ? i + 1 : 0)).filter((n) => n > 0);
  const answeredCount = questions.length - unanswered.length;
  const complete = questions.length > 0 && unanswered.length === 0;
  const many = questions.length > 1;

  const submit = () => {
    if (!complete) return;
    const answers: Record<string, string> = {};
    for (const q of questions) answers[q.question] = answerFor(q);
    onAnswer(req, { behavior: "allow", input: { ...req.input, answers } });
  };

  const skip = () => onAnswer(req, { behavior: "deny", message: "The user chose not to answer. Continue with your best judgment or ask in plain text." });

  /** Ctrl+Enter sends from anywhere in the card. */
  const onCardKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submit();
    }
  };

  /** Number keys pick in the question that has focus; the number after the last option opens "Something else". */
  const onSectionKey = (e: KeyboardEvent, q: Question) => {
    if (e.target instanceof HTMLInputElement || e.ctrlKey || e.altKey || e.metaKey) return;
    if (!/^[1-9]$/.test(e.key)) return;
    const n = Number(e.key);
    if (n <= q.options.length) {
      e.preventDefault();
      choose(q, q.options[n - 1].label);
    } else if (n === q.options.length + 1) {
      e.preventDefault();
      otherRefs.current[q.question]?.focus();
    }
  };

  return (
    <div className="perm ask-card" role="group" aria-label="Question from Claude" onKeyDown={onCardKey}>
      <div className="ask-head">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3" />
          <path d="M12 17h.01" />
        </svg>
        {many ? `Claude has ${questions.length} questions` : "Claude has a question"}
        {many ? (
          <span className="ask-count">
            {answeredCount} of {questions.length} answered
          </span>
        ) : null}
      </div>
      {questions.map((q, qi) => {
        const answered = answerFor(q) !== "";
        const typed = other[q.question] ?? "";
        const otherKey = q.options.length + 1;
        return (
          <fieldset className="ask" key={q.question} onKeyDown={(e) => onSectionKey(e, q)}>
            <legend className="ask-q">
              {many || q.header || answered ? (
                <span className="ask-eyebrow">
                  {many ? <span>{qi + 1}</span> : null}
                  {q.header ? <span className="ask-tag">{q.header}</span> : null}
                  {q.multiSelect ? <span>Pick one or more</span> : null}
                  {answered ? (
                    <span className="ask-done">
                      <Tick />
                      Answered
                    </span>
                  ) : null}
                </span>
              ) : null}
              <span className="ask-text">{q.question}</span>
            </legend>
            <div className="ask-options">
              {q.options.map((o, oi) => {
                const on = (picked[q.question] ?? []).includes(o.label);
                const { text, recommended } = splitRecommended(o.label);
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
                    <span className={q.multiSelect ? "ask-box" : "ask-dot"} aria-hidden="true">
                      {q.multiSelect && on ? <Tick /> : null}
                    </span>
                    <span className="ask-label">
                      {text}
                      {recommended ? <span className="ask-rec">Recommended</span> : null}
                    </span>
                    {oi < 9 ? <kbd>{oi + 1}</kbd> : null}
                    {o.description ? <span className="ask-desc">{o.description}</span> : null}
                    {on && typeof o.preview === "string" && o.preview.trim() ? <pre className="ask-preview">{o.preview}</pre> : null}
                  </button>
                );
              })}
              <label className={`ask-other${typed ? " filled" : ""}`}>
                <Pen />
                <input
                  ref={(el) => {
                    otherRefs.current[q.question] = el;
                  }}
                  aria-label={`Other answer for: ${q.question}`}
                  placeholder={otherKey <= 9 ? `Something else… (${otherKey})` : "Something else…"}
                  value={typed}
                  onChange={(e) => {
                    const v = e.target.value;
                    setOther((o) => ({ ...o, [q.question]: v }));
                    // A typed answer replaces a single choice.
                    if (v && !q.multiSelect) setPicked((p) => ({ ...p, [q.question]: [] }));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
                      e.preventDefault();
                      submit();
                    }
                  }}
                />
              </label>
            </div>
          </fieldset>
        );
      })}
      <div className="ask-foot">
        <button className="perm-btn primary" disabled={!complete} onClick={submit}>
          {many ? "Send answers" : "Send answer"} <kbd>Ctrl+Enter</kbd>
        </button>
        <button className="perm-btn" onClick={skip}>
          Skip
        </button>
        {!complete && questions.length > 0 ? <span className="ask-hint">{missingHint(unanswered, many)}</span> : null}
      </div>
    </div>
  );
}
