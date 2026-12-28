import { useEffect, useRef, useState } from "react";

/** Asks for a chat's new name. Enter saves, Esc or a click outside cancels. */
export function RenameChat({ name, original, onSave, onClose }: { name: string; original: string; onSave: (name: string) => void; onClose: () => void }) {
  const [text, setText] = useState(name);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.select(), []);
  return (
    <div className="qo-veil confirm-veil" onMouseDown={onClose}>
      <form
        className="confirm-box"
        role="dialog"
        aria-modal="true"
        aria-label="Rename chat"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onSave(text);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }}
      >
        <div className="confirm-title">Rename chat</div>
        <input ref={input} className="rename-in" value={text} maxLength={80} placeholder={original} aria-label="Chat name" onChange={(e) => setText(e.target.value)} />
        <div className="confirm-body">The name shows in AroLume only. Leave it empty to use the first message.</div>
        <div className="confirm-btns">
          <button type="button" className="perm-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="perm-btn primary">Save</button>
        </div>
      </form>
    </div>
  );
}
