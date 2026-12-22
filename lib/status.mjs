// What is running, and the small status file bar widgets watch:
//   $XDG_RUNTIME_DIR/gemini-dictate.status = {"state":"idle|recording|working|error|off","ts":...}
// "error" stays until the next dictation or until the panel is opened.
import fs from "node:fs";
import { PID_FILE, QUEUE_DIR, STATUS_FILE, setting } from "./config.mjs";
import { alive } from "./system.mjs";

export const queueList = () => { try { return fs.readdirSync(QUEUE_DIR).map((n) => { const [ts, pid] = n.split("-").map(Number); return { n, ts, pid }; }); } catch { return []; } };

// A pid that is recording, "starting" while one launches, or 0.
export function recordingState() {
  let content, mtime;
  try { content = fs.readFileSync(PID_FILE, "utf8").trim(); mtime = fs.statSync(PID_FILE).mtimeMs; } catch { return 0; }
  if (content.startsWith("starting")) { if (Date.now() - mtime < 4000) return "starting"; }
  else if (alive(+content)) {
    if (Date.now() - mtime < 6 * 60 * 1000) return +content;
    try { process.kill(+content, "SIGKILL"); } catch {}
  }
  try { fs.unlinkSync(PID_FILE); } catch {}
  return 0;
}

export function currentState() {
  if (recordingState()) return "recording";
  if (queueList().some((e) => alive(e.pid))) return "working";
  return setting("enabled") ? "idle" : "off";
}
// Written in place, not replaced, so file watchers keep working.
export function publishStatus({ failed = false } = {}) {
  let state = currentState();
  if (failed && state === "idle") state = "error";
  try { fs.writeFileSync(STATUS_FILE, JSON.stringify({ state, ts: Date.now() }) + "\n", { mode: 0o600 }); } catch {}
  return state;
}
