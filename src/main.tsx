import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import { initTheme } from "./theme";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";

initTheme();
// Backup for the show call in index.html (the window starts hidden).
getCurrentWindow().show().catch(() => {});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// The splash in index.html shows while this code loads. Fade it out once the app has painted
// and the splash has been on screen long enough to be seen.
const SPLASH_MIN_MS = 1200;
getVersion().then((v) => {
  const el = document.getElementById("splash-ver");
  if (el) el.textContent = `v${v}`;
}).catch(() => {});
requestAnimationFrame(() => requestAnimationFrame(() => {
  const splash = document.getElementById("splash");
  if (!splash) return;
  const shownAt = (window as { __splashShownAt?: number }).__splashShownAt ?? Date.now();
  const wait = Math.max(0, SPLASH_MIN_MS - (Date.now() - shownAt));
  setTimeout(() => {
    splash.classList.add("gone");
    setTimeout(() => splash.remove(), 450);
  }, wait);
}));
