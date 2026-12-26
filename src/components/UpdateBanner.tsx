import { useEffect, useRef, useState } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { percent } from "./updateText";

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

type State =
  | { kind: "idle" }
  | { kind: "available"; update: Update }
  | { kind: "downloading"; update: Update; got: number; total: number }
  | { kind: "error"; message: string };

interface Props {
  /** Number of projects where Claude is working right now. Updating closes the app. */
  working: number;
}

/** Checks GitHub for a newer release at start and every 6 hours, and offers to install it. */
export function UpdateBanner({ working }: Props) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const skipped = useRef<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    // The Microsoft Store updates its own build (scripts/make_msix.py sets this).
    if (import.meta.env.VITE_STORE) return;
    const run = () => {
      if (busy.current) return;
      check()
        .then((u) => {
          if (u && u.version !== skipped.current) setState((s) => (s.kind === "idle" ? { kind: "available", update: u } : s));
        })
        // No network, or no release with update files yet: stay quiet.
        .catch(() => {});
    };
    run();
    const t = setInterval(run, CHECK_EVERY_MS);
    return () => clearInterval(t);
  }, []);

  if (state.kind === "idle") return null;

  if (state.kind === "error") {
    return (
      <div className="banner banner-warn" role="status">
        <span>The update failed: {state.message}</span>
        <button className="banner-btn" onClick={() => setState({ kind: "idle" })}>Dismiss</button>
      </div>
    );
  }

  const update = state.update;

  const install = async () => {
    busy.current = true;
    let got = 0;
    let total = 0;
    try {
      await update.downloadAndInstall((e) => {
        if (e.event === "Started") total = e.data.contentLength ?? 0;
        else if (e.event === "Progress") got += e.data.chunkLength;
        setState({ kind: "downloading", update, got, total });
      });
      await relaunch();
    } catch (err) {
      busy.current = false;
      setState({ kind: "error", message: String(err) });
    }
  };

  const later = () => {
    skipped.current = update.version;
    setState({ kind: "idle" });
  };

  if (state.kind === "downloading") {
    const pct = percent(state.got, state.total);
    return (
      <div className="banner banner-warn" role="status">
        <span>Downloading AroLume {update.version}{pct !== null ? ` (${pct}%)` : "…"}. The app restarts when it's done.</span>
      </div>
    );
  }

  return (
    <div className="banner banner-warn" role="status">
      <span>
        AroLume {update.version} is available.
        {working > 0 ? ` Claude is working in ${working === 1 ? "a project" : `${working} projects`}; updating closes the app and stops it.` : ""}
      </span>
      <button className="banner-btn" onClick={install}>Update and restart</button>
      <button className="banner-btn banner-btn-plain" onClick={later}>Later</button>
    </div>
  );
}
