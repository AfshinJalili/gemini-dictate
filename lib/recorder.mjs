// One dictation: record, transcribe, clean up, paste. Runs as its own process.
import fs from "node:fs";
import path from "node:path";
import { audioMeter, wav } from "./audio.mjs";
import { LAST_WAV, OUTPUT, PID_FILE, QUEUE_DIR, STATE_DIR, STOP_FILE, apiKey, historyLimits, log, readConf, setting } from "./config.mjs";
import { openSession, postProcess, transcribeBatch, warmUp } from "./gemini.mjs";
import { History } from "./history.mjs";
import { insertText, makeStreamer } from "./insert.mjs";
import { openMic } from "./mic.mjs";
import { publishStatus, queueList } from "./status.mjs";
import { activeWindow, alive, run, sleep } from "./system.mjs";
import { makeUI, notify, playSound } from "./ui.mjs";

export const openHistory = () => new History(path.join(STATE_DIR, "history"), historyLimits());

// Get the text out of a session that has been sent the whole recording. If the live session fails
// although the recording has sound in it, send the recording to a regular model instead.
export async function transcribe(session, pcm, key, ctxP, { audible = true, secs = pcm.length / 32000, peak = 0, onCleaning } = {}) {
  let raw, via = "live";
  try { raw = await session.end(); }
  catch (err) {
    log(`live: ${err.message} (${secs.toFixed(1)}s audio, peak ${peak})`);
    if (!audible) throw err;
    raw = await transcribeBatch(pcm, key, await ctxP); via = "batch";
    if (!raw) throw err;
  } finally { session.close(); }
  const tRaw = Date.now();
  if (via === "batch") return { raw, text: raw, via, how: setting("postprocess") ? "in batch" : "skipped", tRaw };
  if (setting("postprocess") && raw.trim().length >= 4) onCleaning?.();
  return { raw, via, tRaw, ...await postProcess(raw, key, await ctxP) };
}

// Optional: cap the ALSA "Internal Mic Boost" control. Some laptop mics hum loudly at +20/+30 dB,
// which drowns out speech. Set a max step in ~/.config/gemini-dictate/mic-boost (e.g. "1" = +10 dB)
// or $GEMINI_DICTATE_MIC_BOOST; unset = don't touch the mixer.
async function capMicBoost() {
  const boost = (process.env.GEMINI_DICTATE_MIC_BOOST || readConf("mic-boost") || "keep").trim();
  if (boost === "keep") return;
  let cards = [];
  try { cards = [...fs.readFileSync("/proc/asound/cards", "utf8").matchAll(/^\s*(\d+)\s/gm)].map((m) => m[1]); } catch {}
  for (const card of process.env.GEMINI_DICTATE_CARD ? [process.env.GEMINI_DICTATE_CARD] : cards) {
    const now = (await run("amixer", ["-c", card, "sget", "Internal Mic Boost"], { capture: true })).out.match(/Front Left: (\d+)/)?.[1];
    if (now !== undefined && +now > +boost) { await run("amixer", ["-q", "-c", card, "sset", "Internal Mic Boost", boost]); log(`mic boost card ${card}: ${now} -> ${boost}`); }
  }
}

const queueEntry = (launchTs) => path.join(QUEUE_DIR, `${launchTs}-${process.pid}`);
async function waitTurn(launchTs) { // paste in the order the dictations were started
  const until = Date.now() + 20000;
  while (Date.now() < until && queueList().some((e) => e.ts < launchTs && e.pid !== process.pid && alive(e.pid))) await sleep(50);
}

export async function runRecorder(launchTs) {
  // Signal handlers first: a stop that arrives before them would otherwise be lost (Node uses
  // SIGUSR1 to start its debugger by default).
  let history = null, id = "", failed = false;
  const save = (patch) => { if (history) try { history.update(id, patch); } catch (err) { log("history:", err.message); } };
  const forget = () => { if (history) try { history.remove(id); } catch {} };
  const mic = openMic(); // first of all: you may be talking already
  let finishing = false, aborted = false, setUp = false, early = null;
  const request = (kind) => {
    if (!setUp) { if (!early || kind === "cancel") early = kind; return; } // handled once set up
    if (!finishing) finish(kind); else if (kind === "cancel") aborted = true;
  };
  process.on("SIGUSR1", () => request("stop"));
  process.on("SIGUSR2", () => request("cancel"));
  process.on("SIGTERM", () => request("cancel"));
  const releasePid = () => { try { if (fs.readFileSync(PID_FILE, "utf8").trim() === String(process.pid)) fs.unlinkSync(PID_FILE); } catch {} };
  process.on("exit", () => { mic.kill(); releasePid(); try { fs.unlinkSync(queueEntry(launchTs)); } catch {} publishStatus({ failed }); });
  process.on("uncaughtException", (err) => { log("crash:", err.stack || err.message); process.exit(1); });
  fs.writeFileSync(PID_FILE, String(process.pid));
  publishStatus();

  const key = apiKey();
  const ui = makeUI();
  if (!key) { ui.state("error", "No API key: put it in ~/.config/gemini-dictate/key"); playSound("error"); await sleep(300); await ui.close(); process.exit(1); }

  const session = openSession(key); // connecting takes 1-3 s; audio is buffered meanwhile
  playSound("start");
  ui.state("listening");
  log(`recording started, ${mic.lead()} ms of audio already there`);
  if (setting("postprocess")) warmUp(key);
  capMicBoost();
  const streamer = setting("stream") ? await makeStreamer() : null;
  session.hooks.update = (t) => { ui.text(t); streamer?.update(t); };

  // Stop requests also arrive as a file, in case the key was released before this process was ready.
  // "tap" is a release that came before the start; the two can swap when they are nearly simultaneous.
  const stopPoll = setInterval(() => {
    try { const [kind, ts] = fs.readFileSync(STOP_FILE, "utf8").trim().split(" "); if (+ts >= launchTs - (kind === "tap" ? 30 : 0)) request(kind === "cancel" ? "cancel" : "stop"); } catch {}
  }, 80);

  let bytes = 0, carry = Buffer.alloc(0);
  const kept = []; // copy of the audio for the fallback, the history and $XDG_RUNTIME_DIR/gemini-dictate-last.wav
  const meter = audioMeter();
  mic.listen((chunk) => {
    const { pcm, level } = meter.feed(chunk);
    if (pcm.length) ui.level(level);
    kept.push(pcm);
    carry = Buffer.concat([carry, pcm]);
    while (carry.length >= 3200) { session.sendPcm(carry.subarray(0, 3200)); bytes += 3200; carry = carry.subarray(3200); }
  });

  const exit = async (code = 0) => {
    clearInterval(stopPoll); session.close();
    setTimeout(() => process.exit(code), 1000); // in case the overlay socket doesn't drain
    await ui.close(); setTimeout(() => process.exit(code), 30);
  };

  async function finish(kind) {
    finishing = true;
    // Last resort: never hang around (and keep the overlay spinning) if something below stalls.
    setTimeout(() => { log("watchdog: finishing took over 60 s, exiting"); failed = true; process.exit(1); }, 60000).unref();
    clearInterval(stopPoll); // from here on only signals count: a later cancel is meant for the next dictation
    releasePid(); // a new dictation can start while this one is still being transcribed
    try { fs.mkdirSync(QUEUE_DIR, { recursive: true }); fs.writeFileSync(queueEntry(launchTs), ""); } catch {}
    publishStatus();
    if (kind !== "cancel") playSound("stop");
    await mic.end();
    if (carry.length) { session.sendPcm(carry); bytes += carry.length; carry = Buffer.alloc(0); }
    const pcm = Buffer.concat(kept), secs = bytes / 32000, tEnd = Date.now();
    try { fs.writeFileSync(LAST_WAV, wav(pcm), { mode: 0o600 }); } catch {} // replay with: gemini-dictate file <it> --pp
    if (kind === "cancel" || secs < 0.3) {
      await streamer?.discard();
      log(kind === "cancel" ? "cancelled" : `too short (${secs.toFixed(2)}s)`);
      ui.state("cancelled", kind === "cancel" ? "" : "Too short");
      return exit();
    }
    ui.state("transcribing");
    const { peak } = meter, audible = secs >= 0.8 && peak >= 2500; // is there likely speech in it?
    const ctxP = activeWindow();
    if (setting("history")) try {
      history = openHistory();
      id = history.begin({ ts: launchTs, secs, pcm: audible ? pcm : null });
      ctxP.then((w) => { if (w.class) save({ app: w.class }); });
    } catch (err) { log("history:", err.message); history = null; }
    try {
      const { raw, text, via, how, tRaw } = await transcribe(session, pcm, key, ctxP, { audible, secs, peak, onCleaning: () => ui.state("cleaning") });
      if (aborted) { log("cancelled after transcription"); forget(); ui.state("cancelled"); return exit(); }
      save({ status: "ready", text, raw, cleanup: how });
      await waitTurn(launchTs);
      if (aborted) { log("cancelled before pasting"); forget(); ui.state("cancelled"); return exit(); }
      const result = streamer ? await streamer.finish(text) : await insertText(text);
      if (result !== "failed") save({ status: result });
      log(`ok ${secs.toFixed(1)}s audio, peak ${peak}: transcript ${tRaw - tEnd}ms (${via}), cleanup ${how}, total ${Date.now() - tEnd}ms, ${raw.length} -> ${text.length} chars, ${result}`);
      if (result === "pasted") ui.state("done");
      else if (result === "copied") { ui.state("done", OUTPUT === "clipboard" ? "Copied" : "Copied. Press Ctrl+V to paste it"); }
      else {
        const where = history ? "It's in the history" : "Run: gemini-dictate paste-last";
        playSound("error"); ui.state("error", `Couldn't paste. ${where}`);
        await notify(`Couldn't paste the dictation. ${where}.`, { ms: 8000, transient: false });
      }
    } catch (err) {
      log("error", err.message, `(${secs.toFixed(1)}s audio, peak ${peak})`);
      // Sound but no text: keep the recording, so it can be retried from the history.
      if (audible) save({ status: "failed", error: err.message.slice(0, 200) }); else forget();
      playSound("error");
      failed = audible;
      ui.state("error", audible && history ? "Failed. Retry it from the history" : /no speech/.test(err.message) ? "No speech detected" : "Failed: " + err.message);
    }
    return exit();
  }
  setUp = true;
  if (early) request(early);
  setTimeout(() => request("stop"), 5 * 60 * 1000); // hard cap: 5 minutes per dictation
}

