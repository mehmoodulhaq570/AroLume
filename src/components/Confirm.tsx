import { useEffect, useRef } from "react";

/** A yes/no question over the window. Enter confirms, Esc or a click outside cancels. */
export function Confirm({
  title,
  body,
  yes,
  danger,
  onYes,
  onNo,
}: {
  title: string;
  body: React.ReactNode;
  yes: string;
  danger?: boolean;
  onYes: () => void;
  onNo: () => void;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => btn.current?.focus(), []);
  return (
    <div className="qo-veil confirm-veil" onMouseDown={onNo}>
      <div
        className="confirm-box"
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onNo();
          }
        }}
      >
        <div className="confirm-title">{title}</div>
        <div className="confirm-body">{body}</div>
        <div className="confirm-btns">
          <button type="button" className="perm-btn" onClick={onNo}>Cancel</button>
          <button ref={btn} type="button" className={`perm-btn primary${danger ? " danger" : ""}`} onClick={onYes}>{yes}</button>
        </div>
      </div>
    </div>
  );
}
