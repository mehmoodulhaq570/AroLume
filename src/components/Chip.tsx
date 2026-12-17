import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

interface Option<T extends string> {
  value: T;
  label: string;
  /** Second line in the menu. */
  description?: string;
  /** A heading is shown where the group changes, such as "More models". */
  group?: string;
  /** Shown in red, for a risky choice. */
  danger?: boolean;
}

interface Props<T extends string> {
  label: string;
  icon?: ReactNode;
  value: T;
  options: Option<T>[];
  onChange: (v: T) => void;
  disabled?: boolean;
  title?: string;
  /** Text shown on the chip instead of the selected option's label. */
  text?: ReactNode;
  /** Extra class on the wrapper, for layout. */
  wrapClass?: string;
  tone?: "plain" | "accent" | "danger";
  /** Extra content at the bottom of the open menu, such as a switch. */
  footer?: ReactNode;
}

/** A small pill that opens a list above it. Replaces the native select. */
export function Chip<T extends string>({ label, icon, value, options, onChange, disabled, title, text, tone = "plain", wrapClass, footer }: Props<T>) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", down);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("mousedown", down);
      window.removeEventListener("keydown", key, true);
    };
  }, [open]);

  return (
    <div className={`chip-wrap${wrapClass ? ` ${wrapClass}` : ""}`} ref={root}>
      <button
        type="button"
        className={`chip${tone === "plain" ? "" : ` ${tone}`}`}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={title}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
      >
        {icon}
        {text ?? current?.label}
        {disabled ? null : (
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9" /></svg>
        )}
      </button>
      {open ? (
        <ul className="chip-menu" role="listbox" aria-label={label}>
          {options.map((o, i) => (
            <Fragment key={o.value}>
              {o.group && o.group !== options[i - 1]?.group ? (
                <li role="presentation" className="chip-group">{o.group}</li>
              ) : null}
              <li
                role="option"
                aria-selected={o.value === value}
                className={[o.value === value ? "on" : "", o.danger ? "danger" : ""].filter(Boolean).join(" ")}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange(o.value);
                  setOpen(false);
                }}
              >
                {o.label}
                {o.description ? <span className="chip-desc">{o.description}</span> : null}
              </li>
            </Fragment>
          ))}
          {footer ? <li role="presentation" className="chip-foot">{footer}</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
