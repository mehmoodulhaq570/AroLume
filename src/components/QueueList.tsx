import { useState } from "react";
import type { Attachment } from "../claude/useClaude";

export interface Queued {
  id: number;
  text: string;
  images: Attachment[];
}

interface Props {
  items: Queued[];
  /** Stopped by the user: the queue waits until they send it. */
  paused: boolean;
  /** Claude is free, so a paused queue can be sent now. */
  canResume: boolean;
  onResume: () => void;
  onEdit: (id: number, text: string) => void;
  onRemove: (id: number) => void;
}

/** Messages typed while Claude was working. They go out one by one when it is free. */
export function QueueList({ items, paused, canResume, onResume, onEdit, onRemove }: Props) {
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null);
  if (items.length === 0) return null;

  const save = () => {
    if (!editing) return;
    if (editing.text.trim()) onEdit(editing.id, editing.text.trim());
    else onRemove(editing.id);
    setEditing(null);
  };

  return (
    <div className="queue-wrap">
      <div className="queue" role="list" aria-label="Queued messages">
        <div className="queue-head">
          <b>Queued ({items.length})</b>
          {paused ? (
            canResume ? (
              <button type="button" className="queue-go" onClick={onResume}>
                Send queue
              </button>
            ) : (
              <span>paused after Stop</span>
            )
          ) : (
            <span>sent when Claude is free</span>
          )}
        </div>
        {items.map((q, i) => (
          <div className="queue-item" role="listitem" key={q.id}>
            <span className="queue-n">{i + 1}</span>
            {editing?.id === q.id ? (
              <input
                className="queue-edit"
                autoFocus
                aria-label="Edit queued message"
                value={editing.text}
                onChange={(e) => setEditing({ id: q.id, text: e.target.value })}
                onBlur={save}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    save();
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setEditing(null);
                  }
                }}
              />
            ) : (
              <span className="queue-text" title={q.text}>
                {q.text || "(image)"}
                {q.images.length ? <span className="queue-img"> +{q.images.length} image{q.images.length > 1 ? "s" : ""}</span> : null}
              </span>
            )}
            <button type="button" className="queue-btn" aria-label="Edit" title="Edit" onClick={() => setEditing({ id: q.id, text: q.text })}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
            </button>
            <button type="button" className="queue-btn" aria-label="Remove" title="Remove" onClick={() => onRemove(q.id)}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18" /><line x1="18" y1="6" x2="6" y2="18" /></svg>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
