// A pretend desktop and a pretend Gemini, so the real program can be run from start to paste.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BIN = fileURLToPath(new URL("../bin/gemini-dictate", import.meta.url));
export const tmpDir = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "gd-test-")); t.after(() => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 })); return d; };
export const until = async (check, what = "condition", ms = 15000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await check(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 25)); }
};

// Speaks just enough of the Live API and generateContent. opts: live(text or null = drop the
// connection), clean (function raw -> text, or null = 500), batch (text or null = 500).
export async function fakeGemini(t, opts = {}) {
  const api = { opts: { live: "raw words", clean: (s) => s, batch: null, ...opts }, setups: [], prompts: [], audioBytes: 0 };
  const server = http.createServer((req, res) => {
    let body = ""; req.on("data", (d) => { body += d; }); req.on("end", () => {
      if (req.method === "GET") return res.end("{}");
      const b = JSON.parse(body), parts = b.contents[0].parts, isBatch = parts.some((p) => p.inlineData);
      api.prompts.push(b.systemInstruction.parts[0].text);
      const raw = parts[0].text.replace(/^<transcript>\n|\n<\/transcript>$/g, "");
      const out = isBatch ? api.opts.batch : api.opts.clean?.(raw) ?? null;
      res.end(JSON.stringify(out === null ? { error: { code: 500, status: "INTERNAL" } } : { candidates: [{ content: { parts: [{ text: out }] } }] }));
    });
  });
  server.on("upgrade", (req, sock) => {
    const accept = crypto.createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sock.on("error", () => {});
    const send = (obj) => {
      const d = Buffer.from(JSON.stringify(obj)), h = d.length < 126 ? Buffer.from([0x81, d.length]) : Buffer.from([0x81, 126, d.length >> 8, d.length & 255]);
      sock.write(Buffer.concat([h, d]));
    };
    const onMessage = (m) => {
      if (m.setup) { api.setups.push(m.setup); send({ setupComplete: {} }); }
      const ri = m.realtimeInput;
      if (ri?.audio) api.audioBytes += Buffer.from(ri.audio.data, "base64").length;
      if (ri?.audioStreamEnd) {
        if (api.opts.live === null) return sock.destroy();
        send({ voiceActivity: { type: "ACTIVITY_START" } });
        send({ serverContent: { inputTranscription: { text: api.opts.live } } });
        send({ voiceActivity: { type: "ACTIVITY_END" } });
      }
    };
    let buf = Buffer.alloc(0);
    sock.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 6) { // client frames are always masked
        let len = buf[1] & 127, at = 2;
        if (len === 126) { len = buf.readUInt16BE(2); at = 4; } else if (len === 127) { len = Number(buf.readBigUInt64BE(2)); at = 10; }
        if (buf.length < at + 4 + len) return;
        const mask = buf.subarray(at, at + 4), data = Buffer.from(buf.subarray(at + 4, at + 4 + len)).map((v, i) => v ^ mask[i % 4]), op = buf[0] & 15;
        buf = buf.subarray(at + 4 + len);
        if (op === 8) return sock.end();
        if (op === 1) onMessage(JSON.parse(data.toString()));
      }
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  api.url = `http://127.0.0.1:${server.address().port}`;
  return api;
}

// Stand-ins for the desktop programs. The clipboard is a file, and every wtype call is logged
// with the clipboard at that moment, which is what the app would have received.
export function desktop(t, api, env = {}) {
  const dir = tmpDir(t), bin = path.join(dir, "bin"), clip = path.join(dir, "clip"), typed = path.join(dir, "typed"), win = path.join(dir, "window.json");
  for (const d of ["bin", "run", "conf", "state", "cache", "home"]) fs.mkdirSync(path.join(dir, d));
  const script = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  script("wl-copy", `cat > "${clip}.new"; mv "${clip}.new" "${clip}"`);
  script("wl-paste", `[ -f "${clip}" ] || exit 1\n[ "$1" = -l ] && { echo text/plain; exit 0; }\ncat "${clip}"`);
  script("wtype", `[ -f "${dir}/no-wtype" ] && exit 1\nprintf '%s|' "$*" >> "${typed}"; cat "${clip}" >> "${typed}"; echo >> "${typed}"`);
  script("hyprctl", `cat "${win}"`);
  fs.symlinkSync(process.execPath, path.join(bin, "node"));
  script("notify-send", "echo 1"); script("gdbus", ""); script("amixer", "");
  fs.writeFileSync(path.join(bin, "arecord"), `#!${process.execPath}
const amp = require("fs").existsSync(${JSON.stringify(path.join(dir, "silent"))}) ? 0 : 12000; let n = 0;
setInterval(() => { const b = Buffer.alloc(6400); for (let i = 0; i < 3200; i++) b.writeInt16LE(Math.round(amp * Math.sin((n++) * 0.17)), i * 2); process.stdout.write(b); }, 20);
`, { mode: 0o755 }); // ten times faster than real time
  fs.writeFileSync(win, JSON.stringify({ address: "0x1", class: "firefox", title: "Notes" }));
  const full = {
    PATH: `${bin}:/usr/bin:/bin`, HOME: path.join(dir, "home"), XDG_RUNTIME_DIR: path.join(dir, "run"), XDG_CONFIG_HOME: path.join(dir, "conf"),
    XDG_STATE_HOME: path.join(dir, "state"), XDG_CACHE_HOME: path.join(dir, "cache"), HYPRLAND_INSTANCE_SIGNATURE: "test", TMPDIR: dir,
    GEMINI_API_KEY: "test-key", GEMINI_DICTATE_SOUNDS: "off", GEMINI_DICTATE_OVERLAY: "off", ...(api ? { GEMINI_DICTATE_API_BASE: api.url } : {}), ...env,
  };
  const d = {
    dir, env: full, clip: () => { try { return fs.readFileSync(clip, "utf8"); } catch { return null; } }, setClip: (s) => fs.writeFileSync(clip, s),
    typed: () => { try { return fs.readFileSync(typed, "utf8").trim().split("\n"); } catch { return []; } },
    window: (w) => fs.writeFileSync(win, JSON.stringify(w)), flag: (name) => fs.writeFileSync(path.join(dir, name), ""),
    file: (...p) => path.join(dir, ...p), log: () => { try { return fs.readFileSync(path.join(dir, "run", "gemini-dictate.log"), "utf8"); } catch { return ""; } },
    cli: (...args) => new Promise((resolve) => {
      const c = spawn(BIN, args, { env: full, stdio: ["ignore", "pipe", "pipe"] }); let out = "", err = "";
      c.stdout.setEncoding("utf8").on("data", (s) => { out += s; }); c.stderr.setEncoding("utf8").on("data", (s) => { err += s; });
      c.on("close", (code) => resolve({ code, out, err }));
    }),
    state: async () => JSON.parse((await d.cli("state")).out),
    status: () => { try { return JSON.parse(fs.readFileSync(path.join(dir, "run", "gemini-dictate.status"), "utf8")).state; } catch { return null; } },
    idle: () => until(() => { try { return !fs.existsSync(path.join(dir, "run", "gemini-dictate.pid")) && !fs.readdirSync(path.join(dir, "run", "gemini-dictate.q")).length; } catch { return false; } }, "the dictation to end\n" + d.log()),
    async dictate(kind = "stop") {
      await d.cli("start");
      await until(() => /recording started/.test(d.log().split("\n").slice(-20).join("\n")) && d.status() === "recording", "recording");
      await new Promise((r) => setTimeout(r, 400));
      await d.cli(kind); await d.idle();
    },
  };
  return d;
}
