// What you see and hear while dictating: the overlay, notifications and sounds.
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { wav } from "./audio.mjs";
import { CACHE_DIR, UI_SOCK, log, setting } from "./config.mjs";
import { run, which } from "./system.mjs";

const OVERLAY_QML = fileURLToPath(new URL("../ui/overlay.qml", import.meta.url));

// ---------------------------------------------------------------- notifications (fallback + errors)
// Omarchy's notification daemon ignores the "synchronous" hint and keeps every card for at least
// 8 s, so status updates reuse one card (replaces_id) and close it explicitly when done.
let notifId = 0;
export async function notify(body, { ms = 4000, urgency = "normal", transient = true } = {}) {
  const args = ["-a", "Gemini Dictate", "-p", "-t", String(ms), "-u", urgency];
  if (transient) args.push("-h", "boolean:transient:true");
  if (notifId) args.push("-r", String(notifId));
  args.push("Gemini Dictate", body);
  const r = await run("notify-send", args, { capture: true, timeout: 2000 });
  const id = parseInt(r.out, 10); if (id) notifId = id;
}
function closeNotification() {
  if (!notifId) return;
  run("gdbus", ["call", "--session", "--dest", "org.freedesktop.Notifications", "--object-path", "/org/freedesktop/Notifications",
    "--method", "org.freedesktop.Notifications.CloseNotification", String(notifId)], { timeout: 1500 });
  notifId = 0;
}

// ---------------------------------------------------------------- status UI
// Overlay (Quickshell, ui/overlay.qml) when available, otherwise a single replaced notification.
export function makeUI() {
  const wantOverlay = setting("overlay") && process.env.WAYLAND_DISPLAY && which("qs") && fs.existsSync(OVERLAY_QML);
  let mode = wantOverlay ? "overlay" : "notify";
  let sock = null, connected = false, lastState = null, lastText = "", levelMax = 0, levelTimer = null;
  const write = (obj) => { if (connected) try { sock.write(JSON.stringify(obj) + "\n"); } catch {} };
  const LABELS = { listening: "🎙️ Listening…", transcribing: "✍️ Transcribing…", cleaning: "✨ Cleaning up…" };
  const toNotify = ({ s, msg }) => {
    if (s === "done") { if (msg) notify(msg, { ms: 3000 }); else closeNotification(); }
    else if (s === "error") notify(msg || "Failed", { ms: 5000, urgency: "critical" });
    else if (s === "cancelled") { if (msg) notify(msg, { ms: 1500 }); else closeNotification(); }
    else notify(LABELS[s] || s, { ms: 30000 });
  };
  function fallback(why) {
    if (mode !== "overlay") return;
    log("overlay unavailable:", why); mode = "notify";
    if (lastState) toNotify(lastState);
  }
  if (mode === "overlay") {
    const t0 = Date.now(); let spawned = false;
    const attempt = () => {
      const s = net.connect(UI_SOCK);
      s.on("connect", () => {
        sock = s; connected = true;
        if (lastState) write({ t: "state", ...lastState });
        if (lastText) write({ t: "text", v: lastText });
      });
      s.on("error", (e) => {
        s.destroy();
        if (sock === s) { connected = false; return; }
        if (mode !== "overlay") return;
        if (!spawned) {
          spawned = true;
          if (e.code === "ECONNREFUSED") try { fs.unlinkSync(UI_SOCK); } catch {} // stale socket from a crashed overlay
          // -n: if another overlay is already starting, this one exits and we connect to that one.
          try { spawn("qs", ["-n", "-p", OVERLAY_QML], { detached: true, stdio: "ignore" }).unref(); } catch {}
        }
        if (Date.now() - t0 < 3000) setTimeout(attempt, 50); else fallback("could not connect");
      });
      s.on("close", () => { if (sock === s) connected = false; });
    };
    attempt();
  }
  return {
    state(s, msg = "") {
      lastState = { s, msg };
      if (mode === "overlay") write({ t: "state", s, msg }); else toNotify(lastState);
    },
    level(v) { // throttled to ~25 updates/s, keeping the loudest value in between
      levelMax = Math.max(levelMax, v);
      if (!levelTimer) levelTimer = setTimeout(() => { levelTimer = null; write({ t: "level", v: +levelMax.toFixed(3) }); levelMax = 0; }, 40);
    },
    text(t) {
      t = t.replace(/\s+/g, " ").trim();
      if (t.length > 64) { t = t.slice(-64); const sp = t.indexOf(" "); if (sp > 0 && sp < 20) t = t.slice(sp + 1); t = "…" + t; }
      lastText = t; write({ t: "text", v: t });
    },
    async close() { if (connected) await new Promise((r) => sock.end(r)); },
  };
}

// ---------------------------------------------------------------- sounds
// Short synthesized chirps, written once to ~/.cache/gemini-dictate and played without waiting.
const SOUNDS = {
  start: [[880, 55, 18], [1318, 75]],
  stop: [[1318, 55, 18], [880, 75]],
  error: [[330, 110, 60], [262, 150]],
};
export function playSound(name) {
  if (!setting("sounds")) return;
  const player = ["pw-play", "paplay", "aplay"].find(which); if (!player) return;
  const file = path.join(CACHE_DIR, `${name}-v1.wav`);
  try {
    if (!fs.existsSync(file)) {
      const rate = 44100, out = [];
      for (const [f, ms, gap = 0] of SOUNDS[name]) {
        const n = Math.round(rate * ms / 1000);
        for (let i = 0; i < n; i++) {
          const t = i / rate, env = Math.min(1, i / (rate * 0.004)) * Math.exp(-3.5 * i / n);
          out.push(0.2 * env * (Math.sin(2 * Math.PI * f * t) + 0.2 * Math.sin(4 * Math.PI * f * t)));
        }
        for (let i = 0; i < Math.round(rate * gap / 1000); i++) out.push(0);
      }
      const pcm = Buffer.alloc(out.length * 2); out.forEach((v, i) => pcm.writeInt16LE(Math.round(v * 32767), i * 2));
      fs.mkdirSync(CACHE_DIR, { recursive: true }); fs.writeFileSync(file, wav(pcm, rate));
    }
    spawn(player, player === "aplay" ? ["-q", file] : [file], { detached: true, stdio: "ignore" }).unref();
  } catch {}
}

