#!/usr/bin/env node
// Read the benchmark sentences aloud, one by one: node bench/record.mjs [id ...]
// Recordings go to bench/audio/<id>.wav, which git ignores: it's your voice. Sentences that already
// have a recording are skipped, so you can stop and go on later.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { audioMeter, wav } from "../lib/audio.mjs";
import { parseSentences } from "./metrics.mjs";

const here = import.meta.dirname, out = path.join(here, "audio"), only = process.argv.slice(2);
const all = parseSentences(fs.readFileSync(path.join(here, "sentences.tsv"), "utf8"));
const file = (s) => path.join(out, s.id + ".wav");
const todo = all.filter((s) => only.length ? only.includes(s.id) : !fs.existsSync(file(s)));
if (!todo.length) { console.log("Nothing left to record. Now run: node bench/run.mjs"); process.exit(0); }

const lines = readline.createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const ask = async (msg) => { process.stdout.write(msg); const r = await lines.next(); if (r.done) process.exit(0); return r.value.trim().toLowerCase(); };
fs.mkdirSync(out, { recursive: true, mode: 0o700 });
console.log(`${todo.length} to record. Talk the way you normally dictate, in the place you normally do it.\nEnter starts and stops. After a recording: Enter keeps it, r repeats it, q quits.\n`);

for (const [i, s] of todo.entries()) {
  for (;;) {
    console.log(`\x1b[2m${i + 1}/${todo.length}  ${s.id}\x1b[0m\n\n    \x1b[1m${s.say}\x1b[0m\n`);
    if (await ask("Enter to start: ") === "q") process.exit(0);
    const rec = spawn("arecord", ["-q", "-t", "raw", "-f", "S16_LE", "-r", "16000", "-c", "1", "-"], { stdio: ["ignore", "pipe", "inherit"] });
    const meter = audioMeter(), kept = []; rec.stdout.on("data", (d) => kept.push(meter.feed(d).pcm));
    const closed = new Promise((r) => { rec.on("close", r); rec.on("error", (e) => { console.error(e.message); r(); }); });
    await ask("\x1b[31m● recording\x1b[0m, Enter to stop: ");
    rec.kill("SIGTERM"); await closed;
    const pcm = Buffer.concat(kept);
    const answer = await ask(`${(pcm.length / 32000).toFixed(1)} s${meter.peak < 2500 ? ", very quiet: is the right microphone selected?" : ""}. Enter keeps, r repeats, q quits: `);
    if (answer === "q") process.exit(0);
    if (answer === "r") continue;
    fs.writeFileSync(file(s), wav(pcm), { mode: 0o600 }); console.log(); break;
  }
}
console.log("Done. Now run: node bench/run.mjs"); process.exit(0);
