// Everything that talks to Gemini. The rest of the program only uses warmUp, postProcess,
// transcribeBatch and openSession, so another speech service would replace this file.
import http from "node:http";
import https from "node:https";
import { wav } from "./audio.mjs";
import { MODEL, PP_MODELS, langs, log, setting } from "./config.mjs";
import { cleanupPrompt, transcribePrompt } from "./prompt.mjs";
import { words } from "./words.mjs";

// Another base URL is for the tests and for proxies; your API key is sent to it.
const API = new URL(process.env.GEMINI_DICTATE_API_BASE || "https://generativelanguage.googleapis.com");
const WS_URL = `${API.protocol === "http:" ? "ws" : "wss"}://${API.host}/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=`;

// ---------------------------------------------------------------- Gemini REST (cleanup, fallback)
// One keep-alive connection, opened while you talk, so the cleanup request skips the TLS handshake
// (about 0.8 s on some networks).
const client = API.protocol === "http:" ? http : https;
const agent = new client.Agent({ keepAlive: true, maxSockets: 4 });
function apiRequest(method, apiPath, key, body, { signal, timeout = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = client.request({ hostname: API.hostname, port: API.port || undefined, path: apiPath, method, agent, signal, timeout,
      headers: { "x-goog-api-key": key, ...(body ? { "content-type": "application/json" } : {}) } }, (res) => {
      let d = ""; res.setEncoding("utf8"); res.on("data", (c) => { d += c; });
      res.on("end", () => { try { resolve(JSON.parse(d)); } catch { reject(new Error(`HTTP ${res.statusCode}`)); } });
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(Object.assign(new Error("timeout"), { name: "TimeoutError" })));
    req.on("error", reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
// Two connections: the hedged second request (see postProcess) shouldn't pay for a handshake either.
export const warmUp = (key) => [PP_MODELS[0], PP_MODELS[1] || PP_MODELS[0]].forEach((m) =>
  apiRequest("GET", `/v1beta/models/${m}`, key, null, { timeout: 8000 }).catch(() => {}));
async function generate(model, key, sys, parts, opts) {
  const generationConfig = { temperature: 0 };
  if (/gemini-[3-9]/.test(model)) generationConfig.thinkingConfig = { thinkingLevel: "minimal" };
  const d = await apiRequest("POST", `/v1beta/models/${model}:generateContent`, key,
    { systemInstruction: { parts: [{ text: sys }] }, generationConfig, contents: [{ role: "user", parts }] }, opts);
  if (d.error) throw Object.assign(new Error(`${d.error.code} ${d.error.status}`), { quota: d.error.code === 429 });
  return (d.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("").trim()
    .replace(/^<transcript>\s*|\s*<\/transcript>$/g, "");
}

// Hedged cleanup: the Flash-Lite models usually answer in under a second but sometimes take
// 5-15 s. Start the first model, add the second if it hasn't answered by 1.5 s, retry the first at
// 3.2 s, take whichever valid answer comes first, and fall back to the raw text at 5.5 s.
export function postProcess(raw, key, ctx) {
  if (!setting("postprocess") || raw.trim().length < 4) return Promise.resolve({ text: raw, how: "skipped" });
  const sys = cleanupPrompt(ctx);
  const parts = [{ text: "<transcript>\n" + raw + "\n</transcript>" }];
  const plan = [[PP_MODELS[0], 0], [PP_MODELS[1] || PP_MODELS[0], 1500], [PP_MODELS[0], 3200]];
  const t0 = Date.now();
  return new Promise((resolve) => {
    let done = false, next = 0, inflight = 0;
    const timers = [], aborts = [];
    const finish = (r) => { if (done) return; done = true; timers.forEach(clearTimeout); aborts.forEach((a) => a.abort()); resolve(r); };
    const launch = () => {
      if (done || next >= plan.length) return;
      const [model] = plan[next++]; const ac = new AbortController(); aborts.push(ac); inflight++;
      generate(model, key, sys, parts, { signal: ac.signal, timeout: 6000 }).then((out) => {
        // Guard against the model answering/rewriting instead of cleaning: way shorter or longer -> invalid.
        if (!out || out.length < raw.length * 0.4 || out.length > raw.length * 1.6 + 40) throw new Error(`rejected output (${raw.length} -> ${out.length} chars)`);
        finish({ text: out, how: `${model} ${Date.now() - t0}ms` });
      }).catch((err) => {
        if (done) return;
        log(`postprocess ${model}: ${err.name === "TimeoutError" ? "timeout" : err.message}`);
        launch(); // failed fast (quota, bad output): don't wait for the next slot
      }).finally(() => { inflight--; if (!done && inflight === 0 && next >= plan.length) finish({ text: raw, how: "failed, used raw" }); });
    };
    plan.forEach(([, at]) => timers.push(setTimeout(launch, at)));
    timers.push(setTimeout(() => finish({ text: raw, how: "too slow, used raw" }), 5500));
  });
}

// Fallback when the live session fails or returns nothing although there was sound: send the whole
// recording to a regular model, which transcribes (and cleans) it in one request.
export async function transcribeBatch(pcm, key, ctx) {
  const pp = setting("postprocess");
  const sys = pp ? cleanupPrompt(ctx) : "You transcribe dictation verbatim.";
  const parts = [{ text: transcribePrompt(langs(), pp) }, { inlineData: { mimeType: "audio/wav", data: wav(pcm).toString("base64") } }];
  for (const model of PP_MODELS) {
    const t0 = Date.now();
    try { const out = await generate(model, key, sys, parts, { timeout: 20000 }); log(`batch fallback ${model}: ${Date.now() - t0}ms, ${out.length} chars`); return out; }
    catch (err) { log(`batch fallback ${model}: ${err.name === "TimeoutError" ? "timeout" : err.message}`); }
  }
  return "";
}

// ---------------------------------------------------------------- live transcription session
// Returns { sendPcm(buf), end() -> Promise<text>, hooks, close() }.
export function openSession(key) {
  const t0 = Date.now(), vocabulary = words();
  const ws = new WebSocket(WS_URL + encodeURIComponent(key));
  // The server splits speech at pauses: each segment streams interim text, then one final
  // inputTranscription + generationComplete, and voiceActivity START/END events around it.
  const pending = []; let ready = false, readyAt = 0, failed = null;
  const segments = []; let interim = "", lastMsgAt = 0, endAt = 0, active = false, sawActivity = false, settledAfterEnd = false;
  const joined = () => [...segments, interim].map((s) => s.trim()).filter(Boolean).join(" ");
  const hooks = {}; // hooks.update(text) is called on every interim/final transcript change
  const send = (obj) => { try { ws.send(JSON.stringify(obj)); } catch {} };
  const sendPcm = (buf) => {
    const msg = { realtimeInput: { audio: { mimeType: "audio/pcm;rate=16000", data: Buffer.from(buf).toString("base64") } } };
    ready ? send(msg) : pending.push(msg);
  };
  ws.onopen = () => send({ setup: { model: "models/" + MODEL, inputAudioTranscription: { languageCodes: langs(), ...(vocabulary.length ? { customVocabulary: vocabulary } : {}) } } });
  ws.onmessage = async (e) => {
    let m; try { m = JSON.parse(typeof e.data === "string" ? e.data : await e.data.text()); } catch { return; }
    const now = Date.now();
    if (m.setupComplete) { ready = true; readyAt = now; log(`connected in ${now - t0}ms`); pending.splice(0).forEach(send); return; }
    const sc = m.serverContent || {};
    const va = m.voiceActivity || sc.voiceActivity;
    if (va?.type === "ACTIVITY_START") { active = true; sawActivity = true; lastMsgAt = now; }
    if (va?.type === "ACTIVITY_END") { active = false; lastMsgAt = now; if (endAt) settledAfterEnd = true; }
    if (sc.interimInputTranscription?.text) { interim = sc.interimInputTranscription.text; lastMsgAt = now; }
    if (sc.inputTranscription?.text) { segments.push(sc.inputTranscription.text); interim = ""; lastMsgAt = now; if (endAt) settledAfterEnd = true; }
    if (sc.interimInputTranscription?.text || sc.inputTranscription?.text) hooks.update?.(joined());
  };
  ws.onerror = () => { failed = failed || "connection error"; };
  ws.onclose = (e) => { if (e.code !== 1000) failed = failed || `closed ${e.code} ${e.reason}`.trim(); };
  const end = () => new Promise((resolve, reject) => {
    const started = Date.now();
    const done = (text, err) => { clearInterval(iv); text ? resolve(text) : reject(new Error(err)); };
    let grace = 700;
    const iv = setInterval(() => {
      const now = Date.now();
      if (!endAt) {
        if (ready) {
          pending.splice(0).forEach(send); send({ realtimeInput: { audioStreamEnd: true } }); endAt = now;
          // Audio buffered while connecting is still being worked through: wait longer for silence.
          if (endAt - readyAt < 2000) grace = 1500;
        } else if (failed || now - started > 8000) done("", failed || "could not connect");
        return;
      }
      const text = joined();
      const settled = !interim && !active;
      if (failed) return done(text, failed);
      // Fast path: the segment that was open on release has been finalized.
      if (settled && settledAfterEnd && grace < 1500 && now - lastMsgAt > 150) return done(text, "no speech detected");
      // Otherwise: nothing open and nothing new for a moment.
      if (settled && now - Math.max(endAt, lastMsgAt) > grace) {
        if (text || !sawActivity || now - endAt > 6000) return done(text, "no speech detected");
      }
      // The server never closed the segment: keep what we have once it goes quiet.
      if (!interim && text && now - Math.max(endAt, lastMsgAt) > 2500) return done(text);
      if (now - endAt > 12000) return done(text, "transcription timed out");
    }, 25);
  });
  return { sendPcm, end, hooks, close: () => { try { ws.close(1000); } catch {} } };
}

