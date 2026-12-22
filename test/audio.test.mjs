import assert from "node:assert/strict";
import test from "node:test";
import { audioMeter, readWav, wav } from "../lib/audio.mjs";

const pcm = Buffer.from([1, 2, 3, 4]);
test("wav round trip", () => assert.deepEqual(readWav(wav(pcm)), pcm));
test("extra chunks before the audio are skipped", () => {
  const w = wav(pcm), list = Buffer.from("LIST\x03\0\0\0abc\0", "latin1"); // odd size: one padding byte
  assert.deepEqual(readWav(Buffer.concat([w.subarray(0, 36), list, w.subarray(36)])), pcm);
});
test("other formats are refused", () => { assert.throws(() => readWav(wav(pcm, 44100)), /16 kHz/); assert.throws(() => readWav(Buffer.alloc(50)), /not a WAV/); });
test("chunks split mid-sample give the same audio", () => {
  const src = Buffer.alloc(6400); for (let i = 0; i < 3200; i++) src.writeInt16LE(Math.round(9000 * Math.sin(i / 5)), i * 2);
  const whole = audioMeter().feed(src).pcm, m = audioMeter();
  const parts = Buffer.concat([src.subarray(0, 101), src.subarray(101, 3334), src.subarray(3334)].map((c) => m.feed(c).pcm));
  assert.deepEqual(parts, whole); assert.ok(m.peak > 8000);
});
