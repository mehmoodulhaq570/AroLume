import { useEffect, useRef } from "react";

export const TRUST_TEXT =
  "Claude Code starts as soon as the folder opens, and settings inside the folder can run commands on this PC without asking. Only open folders whose contents you trust. You are asked this once per folder.";

/** Shown in place of a project until the user trusts its folder. Nothing runs in the folder before that. */
export function TrustGate({ folder, onTrust, onClose }: { folder: string; onTrust: () => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  // Focus the box, not a button, so a stray Enter does not trust the folder.
  useEffect(() => box.current?.focus(), []);
  return (
    <div ref={box} className="empty center trust-gate" role="alertdialog" aria-label="Trust this folder?" tabIndex={-1}>
      <h2>Do you trust this folder?</h2>
      <p className="mono">{folder}</p>
      <p>{TRUST_TEXT}</p>
      <div className="trust-btns">
        <button className="perm-btn" onClick={onClose}>Don't open</button>
        <button className="btn-primary" onClick={onTrust}>Trust and open</button>
      </div>
    </div>
  );
}
