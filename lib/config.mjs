// Paths, on/off settings, languages, the API key and the log.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const env = process.env;
const xdg = (name, ...fallback) => path.join(env[name] || path.join(os.homedir(), ...fallback), "gemini-dictate");

export const CONF_DIR = xdg("XDG_CONFIG_HOME", ".config");
export const CACHE_DIR = xdg("XDG_CACHE_HOME", ".cache");
export const STATE_DIR = xdg("XDG_STATE_HOME", ".local", "state");
export const RUN_DIR = env.XDG_RUNTIME_DIR || os.tmpdir();
const runFile = (suffix) => path.join(RUN_DIR, "gemini-dictate" + suffix);
export const PID_FILE = runFile(".pid");       // the dictation that is recording right now
export const ARM_FILE = runFile(".arm");       // "<arecord pid> <file>": a microphone opened by the key, see mic.mjs
export const STOP_FILE = runFile(".stop");     // "stop|cancel|tap <ms>": survives a stop that races the start
export const QUEUE_DIR = runFile(".q");        // dictations still transcribing/cleaning up, pasted in order
export const STATUS_FILE = runFile(".status"); // JSON for bar widgets, see status.mjs
export const LOG_FILE = runFile(".log");
export const LAST_WAV = runFile("-last.wav");
export const LAST_TXT = runFile("-last.txt");
export const UI_SOCK = runFile("-ui.sock");

export const MODEL = env.GEMINI_DICTATE_MODEL || "gemini-3.5-transcribe-live";
export const PP_MODELS = (env.GEMINI_DICTATE_PP_MODELS || "gemini-3.5-flash-lite,gemini-3.1-flash-lite").split(",").map((s) => s.trim()).filter(Boolean);
// paste (default): clipboard + Ctrl+V, then restore the old clipboard. "type" uses wtype, which drops Persian characters in Electron apps.
export const OUTPUT = env.GEMINI_DICTATE_OUTPUT || "paste";

export const log = (...a) => { try { fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${a.join(" ")}\n`, { mode: 0o600 }); } catch {} };
export const readConf = (name) => { try { return fs.readFileSync(path.join(CONF_DIR, name), "utf8"); } catch { return null; } };

// Replace a file in one step, so a reader (or a crash) never sees half of it. Follows symlinks,
// because people keep their config in a dotfiles repository.
export function writeFileAtomic(file, data, mode = 0o600) {
  try { file = fs.realpathSync(file); } catch {}
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, data, { mode }); fs.renameSync(tmp, file); }
  catch (err) { try { fs.unlinkSync(tmp); } catch {} throw err; }
}
export const writeConf = (name, value) => writeFileAtomic(path.join(CONF_DIR, name), value);

// On/off settings: the environment variable wins, then ~/.config/gemini-dictate/<name>, then the default.
export const SETTINGS = {
  enabled: { env: "GEMINI_DICTATE_ENABLED", def: "on", label: "Dictation", help: "main switch; when off, the dictation key does nothing" },
  postprocess: { env: "GEMINI_DICTATE_POSTPROCESS", def: "on", label: "Clean up text", help: "fix punctuation, drop filler words, write technical terms properly" },
  overlay: { env: "GEMINI_DICTATE_OVERLAY", def: "on", label: "Overlay", help: "show a level meter and the live text on screen while you talk" },
  sounds: { env: "GEMINI_DICTATE_SOUNDS", def: "on", label: "Sounds", help: "short sounds for start, stop and errors" },
  context: { env: "GEMINI_DICTATE_CONTEXT", def: "on", label: "Window context", help: "send the focused window's app and title to Gemini, to spell names right" },
  stream: { env: "GEMINI_DICTATE_STREAM", def: "off", label: "Type while talking", help: "put the live text into the focused text box (Hyprland and Sway)" },
  history: { env: "GEMINI_DICTATE_HISTORY", def: "on", label: "Save history", help: "keep recent dictations on this computer" },
};
export const setting = (name) => (env[SETTINGS[name].env] || readConf(name) || SETTINGS[name].def).trim() !== "off";
export const settingLocked = (name) => Boolean(env[SETTINGS[name].env]);
export const setSetting = (name, on) => writeConf(name, (on ? "on" : "off") + "\n");

// Languages you speak (BCP-47), as hints for the recognizer and the cleanup.
export const DEFAULT_LANGS = ["fa-IR", "en-US"];
export function parseLangs(value) {
  const out = [];
  for (const part of String(value || "").split(/[\s,]+/).filter(Boolean)) {
    let code; try { [code] = Intl.getCanonicalLocales(part); } catch { throw new Error(`not a language code: ${part}`); }
    if (!out.includes(code)) out.push(code);
  }
  return out;
}
export function langs() {
  for (const v of [env.GEMINI_DICTATE_LANGS, readConf("langs")]) {
    if (!v) continue;
    try { const l = parseLangs(v); if (l.length) return l; } catch (err) { log(`languages: ${err.message}`); }
  }
  return DEFAULT_LANGS;
}
export const langName = (code) => { try { return new Intl.DisplayNames(["en"], { type: "language" }).of(code.split("-")[0]); } catch { return code; } };

const positiveInt = (v, def) => { const n = parseInt(v, 10); return n > 0 ? n : def; };
export const historyLimits = () => ({
  days: positiveInt(env.GEMINI_DICTATE_HISTORY_DAYS || readConf("history-days"), 7),
  max: positiveInt(env.GEMINI_DICTATE_HISTORY_MAX || readConf("history-max"), 50),
});

export function apiKey() {
  if (env.GEMINI_API_KEY) return env.GEMINI_API_KEY.trim();
  return (readConf("key") || "").split("\n")[0].trim();
}
