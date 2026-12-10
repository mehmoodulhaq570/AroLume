import { useSyncExternalStore } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

/** What the user picked in the status bar. "system" follows Windows. */
export type ThemePref = "system" | "light" | "dark";
export type Theme = "light" | "dark";

const KEY = "ct.theme";
const media = typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: light)") : null;
const listeners = new Set<() => void>();

let pref: ThemePref = readPref();
let snap = { pref, theme: resolve(pref) };

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch { /* storage blocked */ }
  return "system";
}

export function resolve(p: ThemePref, systemLight = media?.matches ?? false): Theme {
  return p === "system" ? (systemLight ? "light" : "dark") : p;
}

function apply() {
  const theme = resolve(pref);
  snap = { pref, theme };
  document.documentElement.dataset.theme = theme;
  // Title bar: null lets Windows decide, which matches "system".
  getCurrentWindow().setTheme(pref === "system" ? null : pref).catch(() => {});
  listeners.forEach((f) => f());
}

export function setThemePref(p: ThemePref) {
  pref = p;
  try { localStorage.setItem(KEY, p); } catch { /* storage blocked */ }
  apply();
}

/** Call once before the first render so the page never flashes the wrong colours. */
export function initTheme() {
  apply();
  media?.addEventListener("change", () => { if (pref === "system") apply(); });
}

function subscribe(f: () => void) {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

export function useTheme() {
  return useSyncExternalStore(subscribe, () => snap);
}
