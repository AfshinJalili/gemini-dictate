// Recent dictations, one JSON file each, so several dictations can finish at the same time without
// a lock. The entry is written (with its recording) as soon as you stop talking and before anything
// is sent off or pasted, so a crash, a dead network or a paste into nothing can't lose it. The
// recording is deleted once there is text.
//
// Entry: { id, ts, status, app, secs, text, raw?, cleanup?, error?, audio?, pid? }
//   status: processing  being transcribed by process `pid`
//           ready       transcribed, not inserted (yet)
//           pasted      paste keys were sent (whether a text box took them can't be known)
//           copied      only on the clipboard
//           failed      no text; `audio` is set if the recording was kept for a retry
import fs from "node:fs";
import path from "node:path";
import { wav, readWav } from "./audio.mjs";
import { writeFileAtomic } from "./config.mjs";
import { alive } from "./system.mjs";

const ID = /^\d{10,16}-\d{1,10}$/; // <start ms>-<pid>; also keeps ids from naming other paths
const STUCK_MS = 10 * 60 * 1000;   // longer than the 5-minute recording cap plus the 60 s watchdog

export class History {
  constructor(dir, { max = 50, days = 7, now = Date.now } = {}) { Object.assign(this, { dir, max, days, now }); }

  #file(id, ext) {
    if (!ID.test(id)) throw new Error(`no such dictation: ${id}`);
    return path.join(this.dir, id + ext);
  }
  #busy(e) { return e.status === "processing" && alive(e.pid) && this.now() - (e.since || e.ts) < STUCK_MS; }
  #write(e) { fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 }); writeFileAtomic(this.#file(e.id, ".json"), JSON.stringify(e)); }
  #read(id) {
    let e; try { e = JSON.parse(fs.readFileSync(this.#file(id, ".json"), "utf8")); } catch { return null; }
    if (!e || e.id !== id || typeof e.ts !== "number") return null;
    // Its process died or hung: show that, and let it be retried.
    if (e.status === "processing" && !this.#busy(e)) Object.assign(e, { status: "failed", error: "Interrupted" });
    return e;
  }

  // Start an entry for a finished recording. The recording goes first: an entry never claims audio that isn't there.
  begin({ ts, app = "", secs = 0, pcm, pid = process.pid }) {
    const e = { id: `${ts}-${pid}`, ts, status: "processing", pid, since: this.now(), app, secs: +secs.toFixed(1), text: "" };
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    if (pcm) { fs.writeFileSync(this.#file(e.id, ".wav"), wav(pcm), { mode: 0o600 }); e.audio = true; }
    this.#write(e);
    this.prune();
    return e.id;
  }

  // Change an entry; does nothing if it was deleted meanwhile. Text makes the recording unnecessary.
  update(id, patch) {
    const e = this.#read(id); if (!e) return null;
    Object.assign(e, patch);
    if (e.status !== "processing") { delete e.pid; delete e.since; }
    if (e.text) { delete e.audio; delete e.error; }
    if (e.raw === e.text) delete e.raw;
    this.#write(e);
    if (!e.audio) this.#unlink(id, ".wav");
    return e;
  }

  get(id) { return ID.test(id) ? this.#read(id) : null; }
  audio(id) { return readWav(fs.readFileSync(this.#file(id, ".wav"))); }

  // Newest first.
  list({ query = "", limit = Infinity } = {}) {
    let names; try { names = fs.readdirSync(this.dir); } catch { return []; }
    const q = searchable(query);
    return names.filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -5)).filter((id) => ID.test(id))
      .map((id) => this.#read(id)).filter((e) => e && (!q || searchable(`${e.text} ${e.raw || ""} ${e.app}`).includes(q)))
      .sort((a, b) => b.ts - a.ts).slice(0, limit);
  }

  #unlink(id, ext) { try { fs.unlinkSync(this.#file(id, ext)); return true; } catch { return false; } }
  remove(id) { this.#unlink(id, ".wav"); return this.#unlink(id, ".json"); }

  // Delete everything, except dictations that are being transcribed right now.
  clear() { let n = 0; for (const e of this.list()) if (!this.#busy(e) && this.remove(e.id)) n++; this.#sweep(5000); return n; }

  prune() {
    const oldest = this.now() - this.days * 86400_000;
    this.list().forEach((e, i) => { if (!this.#busy(e) && (i >= this.max || e.ts < oldest)) this.remove(e.id); });
    this.#sweep(STUCK_MS);
  }
  // Recordings and temporary files left behind by a crash, and unreadable entries.
  #sweep(minAge) {
    let names; try { names = fs.readdirSync(this.dir); } catch { return; }
    for (const n of names) {
      const file = path.join(this.dir, n), id = n.replace(/\.(json|wav)$/, "");
      if (!ID.test(id) && !n.endsWith(".tmp")) continue; // not ours
      if (ID.test(id) && this.#read(id)) continue;
      try { if (this.now() - fs.statSync(file).mtimeMs >= minAge) fs.unlinkSync(file); } catch {}
    }
  }
}

// Search ignores case, half-spaces, and the Arabic forms of Persian letters.
export const searchable = (s) => String(s).toLowerCase().replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[‌‍]/g, " ").replace(/\s+/g, " ").trim();
