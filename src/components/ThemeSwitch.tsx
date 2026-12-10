import { useEffect, useRef, useState } from "react";
import { setThemePref, useTheme, type ThemePref } from "../theme";

const OPTIONS: { value: ThemePref; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const SUN = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>;
const MOON = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>;

/** Status bar button: System / Light / Dark. */
export function ThemeSwitch() {
  const { pref, theme } = useTheme();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    window.addEventListener("mousedown", down);
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("mousedown", down); window.removeEventListener("keydown", key, true); };
  }, [open]);

  const label = OPTIONS.find((o) => o.value === pref)!.label;
  return (
    <span className="theme-sw" ref={box}>
      <button className="sb-btn" title="Theme" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {theme === "light" ? SUN : MOON}{label}
      </button>
      {open ? (
        <ul className="chip-menu theme-menu" role="menu">
          {OPTIONS.map((o) => (
            <li key={o.value} role="menuitemradio" aria-checked={pref === o.value} className={pref === o.value ? "on" : ""}
              onClick={() => { setThemePref(o.value); setOpen(false); }}>
              {o.label}{o.value === "system" ? <span className="theme-hint">follows Windows</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </span>
  );
}
