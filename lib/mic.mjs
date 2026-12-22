// The microphone. The dictation key opens it from bin/gemini-dictate (a shell script, much quicker
// than starting Node): arecord writes to a file in $XDG_RUNTIME_DIR, and the dictation takes over
// that recording here. Without one, it starts its own.
import { spawn } from "node:child_process";
import fs from "node:fs";
import { ARM_FILE, log } from "./config.mjs";
import { sleep } from "./system.mjs";

// -t raw gives headerless little-endian PCM (pw-record on a pipe emits Sun .snd: header + big-endian).
export const ARECORD = ["-q", "-t", "raw", "-f", "S16_LE", "-r", "16000", "-c", "1", "--buffer-time=500000", "--period-time=20000", "-"];

function takeOver() {
  try {
    const [, pid, file] = fs.readFileSync(ARM_FILE, "utf8").match(/^(\d+) (.+)$/m);
    fs.unlinkSync(ARM_FILE);
    const fd = fs.openSync(file, "r");
    fs.unlinkSync(file); // still readable through fd, and gone when this process ends
    return { pid: +pid, fd };
  } catch { return null; }
}

// lead(): ms recorded so far; listen(fn): get the audio, from the beginning; end(): stop recording
// and deliver the rest.
export function openMic() {
  let stopped = false;
  const armed = takeOver();
  if (armed) {
    const kill = () => { if (!stopped) { stopped = true; try { process.kill(armed.pid, "SIGTERM"); } catch {} } };
    const buf = Buffer.alloc(65536);
    let read = () => {}, timer;
    return {
      kill, lead: () => Math.round(fs.fstatSync(armed.fd).size / 32),
      listen(fn) {
        read = () => { let n; while ((n = fs.readSync(armed.fd, buf, 0, buf.length, null)) > 0) fn(Buffer.from(buf.subarray(0, n))); };
        read(); timer = setInterval(read, 25);
      },
      async end() { kill(); await sleep(100); clearInterval(timer); read(); },
    };
  }
  const rec = spawn("arecord", ARECORD, { stdio: ["ignore", "pipe", "ignore"] });
  rec.on("error", (err) => log("arecord:", err.message));
  const kill = () => { if (!stopped) { stopped = true; rec.kill("SIGTERM"); } };
  return { kill, lead: () => 0, listen(fn) { rec.stdout.on("data", fn); }, async end() { kill(); await sleep(100); } };
}
