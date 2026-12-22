#!/usr/bin/env node
// Transcribe the recordings with each system and write bench/results.md.
//   node bench/run.mjs [--systems live,cleaned,batch] [--engine name='command'] [--fast] [--force] [--audio dir] [--out dir]
//
// live     the live transcript, as it comes from Gemini
// cleaned  the same transcript after the cleanup step: what gemini-dictate pastes
// batch    the whole recording in one request to the cleanup model: the fallback
// --engine runs another program: it gets all WAV paths as arguments and prints one JSON line per
//          file, {"file": "...", "text": "...", "ms": 123}. See whisper.py.
// --fast   sends the audio at once instead of at speaking pace. Quicker, but the times mean nothing.
// Finished transcripts are saved and reused, so a run that hits a quota can be continued.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { apiKey } from "../lib/config.mjs";
import { parseSentences, score, summarize } from "./metrics.mjs";

const here = import.meta.dirname;
const { values: opt } = parseArgs({ options: {
  systems: { type: "string", default: "live,cleaned,batch" }, engine: { type: "string", multiple: true, default: [] },
  fast: { type: "boolean", default: false }, force: { type: "boolean", default: false },
  audio: { type: "string", default: path.join(here, "audio") }, out: { type: "string", default: here } } });

const systems = opt.systems.split(",").filter(Boolean);
const engines = opt.engine.map((e) => { const i = e.indexOf("="); if (i < 1) throw new Error(`--engine needs name=command: ${e}`); return { name: e.slice(0, i), cmd: e.slice(i + 1) }; });
const wavOf = (s) => path.join(opt.audio, s.id + ".wav");
const all = parseSentences(fs.readFileSync(path.join(here, "sentences.tsv"), "utf8"));
const sentences = all.filter((s) => fs.existsSync(wavOf(s)));
if (!sentences.length) { console.error("No recordings yet. Run: node bench/record.mjs"); process.exit(1); }

const RAW = path.join(opt.out, "results.json");
let saved = {}; if (!opt.force) try { saved = JSON.parse(fs.readFileSync(RAW, "utf8")); } catch {}
const has = (system, s) => saved[system]?.[s.id] !== undefined;
const keep = (system, s, r) => { (saved[system] ??= {})[s.id] = r; fs.writeFileSync(RAW, JSON.stringify(saved, null, 1) + "\n"); };

// Your own words, prompt and settings would make the result impossible to compare, so run with the defaults.
const key = apiKey();
process.env.XDG_CONFIG_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "gd-bench-"));
process.on("exit", () => fs.rmSync(process.env.XDG_CONFIG_HOME, { recursive: true, force: true }));
for (const k of Object.keys(process.env)) if (/^GEMINI_DICTATE_(POSTPROCESS|CONTEXT|LANGS)$/.test(k)) delete process.env[k];
const { openSession, postProcess, transcribeBatch, warmUp } = await import("../lib/gemini.mjs");
const { readWav } = await import("../lib/audio.mjs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
if (systems.length && !key) { console.error("No API key, so only --engine systems are run."); systems.length = 0; }
for (const [i, s] of sentences.entries()) {
  if (systems.every((x) => has(x, s))) continue;
  const pcm = readWav(fs.readFileSync(wavOf(s)));
  process.stdout.write(`${i + 1}/${sentences.length} ${s.id} `);
  try {
    const wantLive = ["live", "cleaned"].some((x) => systems.includes(x) && !has(x, s));
    if (wantLive) {
      const session = openSession(key); warmUp(key);
      for (let at = 0; at < pcm.length; at += 3200) { session.sendPcm(pcm.subarray(at, at + 3200)); if (!opt.fast) await sleep(100); }
      const t0 = Date.now();
      const raw = await session.end().finally(() => session.close());
      const ms = Date.now() - t0;
      keep("live", s, { text: raw, ms: opt.fast ? null : ms });
      if (systems.includes("cleaned")) {
        const r = await postProcess(raw, key, null);
        // A timeout still counts: that is what a user would get. A used-up quota doesn't.
        if (r.how.startsWith("failed")) throw new Error("cleanup failed (quota?), not counted");
        keep("cleaned", s, { text: r.text, ms: opt.fast ? null : Date.now() - t0, how: r.how });
      }
    }
    if (systems.includes("batch") && !has("batch", s)) {
      const t0 = Date.now(), text = await transcribeBatch(pcm, key, null);
      if (!text) throw new Error("batch failed (quota?), not counted");
      keep("batch", s, { text, ms: Date.now() - t0 });
    }
    console.log("ok");
  } catch (err) { failures++; console.log(err.message); }
}

for (const e of engines) {
  const todo = sentences.filter((s) => !has(e.name, s)); if (!todo.length) continue;
  console.log(`${e.name}: ${todo.length} recordings`);
  const byFile = new Map(todo.map((s) => [path.resolve(wavOf(s)), s]));
  await new Promise((resolve, reject) => {
    const c = spawn("sh", ["-c", `${e.cmd} "$@"`, "sh", ...byFile.keys()], { stdio: ["ignore", "pipe", "inherit"] });
    let buf = ""; c.stdout.setEncoding("utf8").on("data", (d) => {
      buf += d; const lines = buf.split("\n"); buf = lines.pop();
      for (const l of lines) { let r; try { r = JSON.parse(l); } catch { continue; } const s = byFile.get(path.resolve(r.file)); if (s) keep(e.name, s, { text: String(r.text), ms: r.ms ?? null }); }
    });
    c.on("error", reject); c.on("close", (code) => code ? reject(new Error(`${e.name} exited with ${code}`)) : resolve());
  });
}

// ---------------------------------------------------------------- report
const pct = (x) => Number.isFinite(x) ? (100 * x).toFixed(1) + "%" : "–", sec = (ms) => Number.isFinite(ms) ? (ms / 1000).toFixed(1) + " s" : "–";
const names = [...new Set([...["live", "cleaned", "batch"].filter((n) => saved[n]), ...Object.keys(saved)])];
// Compare systems on the same sentences only.
const common = sentences.filter((s) => names.every((n) => has(n, s)));
const rows = (n, list = common) => list.map((s) => ({ ...score(s, saved[n][s.id].text), ms: saved[n][s.id].ms ?? NaN }));
const table = (head, body) => [head, head.map((_, i) => i ? "---:" : "---"), ...body].map((r) => `| ${r.join(" | ")} |`).join("\n");
const cats = [...new Set(common.map((s) => s.category))];
let md = `# Benchmark results\n\n${common.length} of ${all.length} sentences, ${new Date().toISOString().slice(0, 10)}. How it's measured: [README.md](README.md).\n\n`;
md += table(["System", "Word errors", "95% interval", "Letter errors", "Terms right", "Median time", "90% within"],
  names.map((n) => { const r = summarize(rows(n)); return [n, pct(r.wer), `${pct(r.low)} – ${pct(r.high)}`, pct(r.cer), pct(r.terms), sec(r.p50), sec(r.p90)]; }));
md += "\n\n## Word errors by kind of sentence\n\n" + table(["System", ...cats.map((c) => `${c} (${common.filter((s) => s.category === c).length})`)],
  names.map((n) => [n, ...cats.map((c) => pct(summarize(rows(n, common.filter((s) => s.category === c)), { rounds: 0 }).wer))]));
md += "\n\n## Every sentence\n";
for (const s of common) md += `\n**${s.id}** ${s.text}\n${names.map((n) => `- ${n}: ${saved[n][s.id].text.replace(/\s+/g, " ")}`).join("\n")}\n`;
if (common.length) { fs.writeFileSync(path.join(opt.out, "results.md"), md); console.log("\n" + md.split("\n## Every")[0] + `\nWritten to ${path.join(opt.out, "results.md")}`); }
else console.log("No sentence has a transcript from every system yet, so there is nothing to compare.");
if (failures) { console.error(`${failures} sentences failed. Run the same command again to continue.`); process.exit(1); }
process.exit(0);
