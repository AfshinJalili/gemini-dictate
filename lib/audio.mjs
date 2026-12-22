// 16-bit mono PCM helpers.
export const RATE = 16000;

export function wav(pcm, rate = RATE) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

// The PCM data of a 16 kHz mono 16-bit WAV. Files from other tools can have extra chunks before
// the data, so walk them instead of skipping 44 bytes.
export function readWav(buf) {
  if (buf.toString("latin1", 0, 4) !== "RIFF" || buf.toString("latin1", 8, 12) !== "WAVE") throw new Error("not a WAV file");
  let fmt = null;
  for (let at = 12; at + 8 <= buf.length;) {
    const id = buf.toString("latin1", at, at + 4), size = buf.readUInt32LE(at + 4), body = at + 8;
    if (id === "fmt ") fmt = { ch: buf.readUInt16LE(body + 2), rate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    if (id === "data") {
      if (!fmt || fmt.ch !== 1 || fmt.rate !== RATE || fmt.bits !== 16) throw new Error("need a 16 kHz mono 16-bit WAV (convert with: ffmpeg -i in -ar 16000 -ac 1 -c:a pcm_s16le out.wav)");
      return buf.subarray(body, Math.min(buf.length, body + size));
    }
    at = body + size + (size % 2);
  }
  throw new Error("WAV file has no audio data");
}

// 2nd-order high-pass at 90 Hz (removes hum/rumble below the voice range).
export function highPass(freq = 90, rate = RATE) {
  const w = 2 * Math.PI * freq / rate, q = Math.SQRT1_2, a = Math.sin(w) / (2 * q), c = Math.cos(w), a0 = 1 + a;
  const b0 = (1 + c) / 2 / a0, b1 = -(1 + c) / a0, b2 = b0, a1 = -2 * c / a0, a2 = (1 - a) / a0; let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => { const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
}

// Turns arecord's chunks into filtered PCM and measures it: feed(chunk) -> { pcm, level 0..1 }.
export function audioMeter() {
  const hp = highPass(); let odd = Buffer.alloc(0);
  const meter = {
    peak: 0,
    feed(chunk) {
      const raw = odd.length ? Buffer.concat([odd, chunk]) : chunk; // a chunk can end mid-sample
      odd = raw.length % 2 ? raw.subarray(raw.length - 1) : Buffer.alloc(0);
      const pcm = Buffer.alloc(raw.length - odd.length);
      let sum = 0;
      for (let i = 0; i < pcm.length; i += 2) {
        const v = Math.max(-32768, Math.min(32767, Math.round(hp(raw.readInt16LE(i)))));
        pcm.writeInt16LE(v, i); sum += v * v; if (Math.abs(v) > meter.peak) meter.peak = Math.abs(v);
      }
      const db = pcm.length ? 20 * Math.log10(Math.sqrt(sum / (pcm.length / 2)) / 32768 + 1e-9) : -99;
      return { pcm, level: Math.max(0, Math.min(1, (db + 52) / 40)) };
    },
  };
  return meter;
}
