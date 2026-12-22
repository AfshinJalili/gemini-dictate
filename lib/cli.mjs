// Every command except the few that bin/gemini-dictate handles itself to open the microphone sooner.
import { spawn } from "node:child_process";
import fs from "node:fs";
import * as conf from "./config.mjs";
import { openSession, postProcess, warmUp } from "./gemini.mjs";
import { copy, insertText } from "./insert.mjs";
import { openHistory, runRecorder, transcribe } from "./recorder.mjs";
import { currentState, publishStatus, queueList, recordingState } from "./status.mjs";
import { alive, run, sleep, which } from "./system.mjs";
import { addWord, removeWord, words } from "./words.mjs";
import { readWav } from "./audio.mjs";

const { SETTINGS, setting } = conf;
const SELF = fs.realpathSync(process.argv[1]);
const VERSION = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

const USAGE = `usage: gemini-dictate <command>

Dictate (bind these to a key):
  start | stop                 begin / finish a dictation (key press / release)
  toggle                       start or finish
  arm | disarm                 open the microphone early / drop that audio unless a dictation started
  cancel                       stop and discard (also one that is still cleaning up)
  paste-last                   paste the last dictation again

History, words and settings:
  panel                        open or close the panel (needs Quickshell)
  history [search]             list recent dictations
  history copy|paste|show|retry|delete <id>
  history clear                delete all of them
  history on|off               save new dictations or not
  words [add|remove <word>]    names and jargon to spell exactly
  langs [fa-IR,en-US]          languages you speak
  ${Object.keys(SETTINGS).filter((n) => n !== "history").join("|")} [on|off|toggle]
  status                       show the settings
  doctor                       check the setup

Testing:
  clean "text"                 run the cleanup on typed text
  file X.wav [--realtime] [--pp]   transcribe a 16 kHz mono WAV
  state                        everything the panel shows, as JSON`;

const fail = (msg, code = 1) => { console.error(msg); process.exit(code); };
const needKey = () => conf.apiKey() || fail("No API key: put it in ~/.config/gemini-dictate/key or set GEMINI_API_KEY");

// ---------------------------------------------------------------- dictating
function start() {
  if (!setting("enabled") || recordingState()) return;
  try { fs.writeFileSync(conf.PID_FILE, "starting", { flag: "wx" }); } catch { return; } // another start won the race
  spawn(process.execPath, [SELF, "__run", String(Date.now())], { detached: true, stdio: "ignore" }).unref();
}
function stop(kind) {
  try { fs.writeFileSync(conf.STOP_FILE, `${kind} ${Date.now()}`); } catch {}
  const p = recordingState();
  if (typeof p === "number" && p) { process.kill(p, kind === "cancel" ? "SIGUSR2" : "SIGUSR1"); return; }
  if (kind === "cancel" && !p) { // nothing recording: abort the newest dictation that is still cleaning up
    const newest = queueList().filter((e) => alive(e.pid)).sort((a, b) => b.ts - a.ts)[0];
    if (newest) process.kill(newest.pid, "SIGUSR2");
  }
}

function switchCommand(name, v) {
  if (v === "on" || v === "off" || v === "toggle") { conf.setSetting(name, v === "toggle" ? !setting(name) : v === "on"); publishStatus(); }
  else if (v) fail(`usage: gemini-dictate ${name} [on|off|toggle]`, 2);
  console.log(`${name}: ${setting(name) ? "on" : "off"}${conf.settingLocked(name) ? ` (set by $${SETTINGS[name].env})` : ""}`);
}

// ---------------------------------------------------------------- history
const forgetLast = () => { for (const f of [conf.LAST_TXT, conf.LAST_WAV]) try { fs.unlinkSync(f); } catch {} };

async function historyCommand(args) {
  const history = openHistory(), [sub, id] = args;
  const entry = () => history.get(id || "") || fail(`No such dictation: ${id || "(give an id)"}`);
  const text = () => entry().text || fail("That dictation has no text. Try: gemini-dictate history retry " + id);
  switch (sub) {
    case "show": { const e = entry(); console.log(e.text || `(${e.error || e.status})`); if (e.raw) console.error("raw: " + e.raw); return; }
    case "copy": if (!(await copy(text()))) fail("Couldn't copy (is wl-copy installed?)"); return;
    case "paste": { const t = text(); await sleep(250); process.exit((await insertText(t)) === "failed" ? 1 : 0); } // let the panel or hotkey go away first
    case "delete": {
      const e = entry(); history.remove(id);
      try { if (fs.readFileSync(conf.LAST_TXT, "utf8") === e.text) forgetLast(); } catch {}
      return;
    }
    case "clear": { const n = history.clear(); forgetLast(); console.log(`Deleted ${n} dictation${n === 1 ? "" : "s"}.`); return; }
    case "retry": return retry(history, entry());
    default:
      for (const e of history.list({ query: args.join(" ") })) {
        const when = new Date(e.ts).toLocaleString("sv").slice(0, 16);
        console.log(`${e.id}  ${when}  ${e.status.padEnd(10)}  ${(e.text || `(${e.error || "no text"})`).replace(/\s+/g, " ").slice(0, 100)}`);
      }
  }
}

async function retry(history, e) {
  if (e.status === "processing") fail("That dictation is still being transcribed.");
  if (!e.audio) fail("The recording of that dictation wasn't kept.");
  const key = needKey(), pcm = history.audio(e.id);
  history.update(e.id, { status: "processing", pid: process.pid, since: Date.now() });
  try {
    const session = openSession(key);
    for (let i = 0; i < pcm.length; i += 3200) session.sendPcm(pcm.subarray(i, i + 3200));
    const r = await transcribe(session, pcm, key, { class: "", title: "" });
    history.update(e.id, { status: "ready", text: r.text, raw: r.raw, cleanup: r.how });
    publishStatus();
    console.log(r.text); process.exit(0);
  } catch (err) {
    history.update(e.id, { status: "failed", error: err.message.slice(0, 200) });
    fail("Failed again: " + err.message);
  }
}

// ---------------------------------------------------------------- panel
const PANEL_QML = fs.realpathSync(new URL("../ui/panel.qml", import.meta.url));
async function panel() {
  if (!which("qs")) fail("The panel needs Quickshell (qs): https://quickshell.org");
  publishStatus(); // opening the panel clears an error from the bar icon
  // A panel that is already running opens or closes; otherwise start one.
  if ((await run("qs", ["ipc", "-p", PANEL_QML, "call", "panel", "toggle"])).code === 0) return;
  spawn("qs", ["-n", "-p", PANEL_QML], { detached: true, stdio: "ignore",
    env: { ...process.env, GEMINI_DICTATE_NODE: process.execPath, GEMINI_DICTATE_SELF: SELF } }).unref();
}

// Everything the panel shows. The API key itself is never included.
function state() {
  const settings = Object.entries(SETTINGS).map(([name, s]) => ({ name, label: s.label, help: s.help, on: setting(name), locked: conf.settingLocked(name) }));
  return {
    version: VERSION, state: currentState(), hasKey: Boolean(conf.apiKey()), settings, words: words(),
    langs: conf.langs(), langsLocked: Boolean(process.env.GEMINI_DICTATE_LANGS), limits: conf.historyLimits(),
    history: openHistory().list().map(({ pid, since, ...e }) => e),
  };
}

// ---------------------------------------------------------------- testing
async function transcribeFile(file, realtime, pp) {
  const key = needKey();
  let pcm; try { pcm = readWav(fs.readFileSync(file)); } catch (err) { fail(`${file}: ${err.message}`); }
  const s = openSession(key);
  if (pp) warmUp(key);
  for (let i = 0; i < pcm.length; i += 3200) { s.sendPcm(pcm.subarray(i, i + 3200)); if (realtime) await sleep(100); } // realtime: like a held key
  const t0 = Date.now();
  let text; try { text = await s.end(); } catch (err) { fail(err.message); }
  s.close();
  console.log(text);
  console.error(`(transcript ${Date.now() - t0} ms after end of audio)`);
  if (pp) { const r = await postProcess(text, key, null); console.log("cleaned:", r.text); console.error(`(postprocess: ${r.how})`); }
}

const [cmd = "help", ...args] = process.argv.slice(2);
try {
  switch (cmd) {
    case "start": start(); break;
    case "stop": stop("stop"); break;
    case "cancel": stop("cancel"); break;
    case "toggle": recordingState() ? stop("stop") : start(); break;
    case "__run": await runRecorder(+args[0] || Date.now()); break;
    case "paste-last": {
      let text; try { text = fs.readFileSync(conf.LAST_TXT, "utf8"); } catch { text = openHistory().list().find((e) => e.text)?.text; }
      if (!text) fail("No dictation yet.");
      await sleep(150); // let the hotkey's modifiers go up
      process.exit((await insertText(text)) === "failed" ? 1 : 0);
    }
    case "history": if (["on", "off", "toggle"].includes(args[0])) switchCommand(cmd, args[0]); else await historyCommand(args); break;
    case "words": {
      const [sub, ...rest] = args, word = rest.join(" ");
      if (sub === "add") addWord(word);
      else if (sub === "remove") { if (!removeWord(word)) fail(`Not in the list: ${word}`); }
      else if (sub) fail("usage: gemini-dictate words [add|remove <word>]", 2);
      else for (const w of words()) console.log(w);
      break;
    }
    case "langs":
      if (args.length) { const l = conf.parseLangs(args.join(",")); if (!l.length) fail("Give at least one language, like fa-IR,en-US"); conf.writeConf("langs", l.join(",") + "\n"); }
      console.log(conf.langs().map((l) => `${l} (${conf.langName(l)})`).join(", "));
      break;
    case "panel": await panel(); break;
    case "state": console.log(JSON.stringify(state())); break;
    case "status": {
      const { days, max } = conf.historyLimits();
      for (const [name, s] of Object.entries(SETTINGS)) console.log(`${name.padEnd(12)} ${setting(name) ? "on " : "off"}  ${s.help}${conf.settingLocked(name) ? ` (set by $${s.env})` : ""}`);
      console.log(`${"languages".padEnd(12)} ${conf.langs().join(", ")}`);
      console.log(`${"kept for".padEnd(12)} ${days} days, ${max} dictations at most`);
      console.log(`${"model".padEnd(12)} ${conf.MODEL}; cleanup: ${conf.PP_MODELS.join(", ")}`);
      publishStatus();
      break;
    }
    case "doctor": process.exit(await (await import("./doctor.mjs")).doctor() ? 0 : 1);
    case "clean": { // test the cleanup prompt: gemini-dictate clean "text" (or text on stdin)
      const text = args.join(" ") || fs.readFileSync(0, "utf8");
      const r = await postProcess(text.trim(), needKey(), null);
      console.log(r.text); console.error(`(${r.how})`); process.exit(0);
    }
    case "file": await transcribeFile(args[0], args.includes("--realtime"), args.includes("--pp")); process.exit(0);
    case "version": case "--version": console.log(VERSION); break;
    case "help": case "--help": case "-h": console.log(USAGE); break;
    default: if (!SETTINGS[cmd]) fail(USAGE, 2); switchCommand(cmd, args[0]);
  }
} catch (err) { fail(err.message); }
