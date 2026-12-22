import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { History, searchable } from "../lib/history.mjs";
import { tmpDir } from "./helpers.mjs";

const NOW = 1_800_000_000_000, DAY = 86400_000, DEAD_PID = 2 ** 22 + 1;
const make = (t, opts) => new History(path.join(tmpDir(t), "h"), { now: () => NOW, ...opts });
const pcm = Buffer.alloc(3200, 1);
const add = (h, ts, text, extra = {}) => { const id = h.begin({ ts, pcm, secs: 1 }); if (text) h.update(id, { status: "pasted", text, ...extra }); return id; };

test("the recording is kept until there is text", (t) => {
  const h = make(t), id = h.begin({ ts: NOW, pcm, secs: 1.234 });
  assert.equal(h.get(id).status, "processing");
  assert.deepEqual(h.audio(id), pcm);
  h.update(id, { status: "ready", text: "hi", raw: "hi" });
  const e = h.get(id);
  assert.deepEqual([e.text, e.raw, e.audio, e.pid, e.secs], ["hi", undefined, undefined, undefined, 1.2]);
  assert.deepEqual(fs.readdirSync(h.dir), [id + ".json"]);
});

test("a failed dictation keeps its recording", (t) => {
  const h = make(t), id = h.begin({ ts: NOW, pcm, secs: 1 });
  h.update(id, { status: "failed", error: "closed 1006" });
  assert.equal(h.get(id).audio, true);
  assert.deepEqual(h.audio(id), pcm);
});

test("a dictation whose process died can be retried", (t) => {
  const h = make(t), id = h.begin({ ts: NOW, pcm, secs: 1, pid: DEAD_PID });
  assert.deepEqual([h.get(id).status, h.get(id).error, h.get(id).audio], ["failed", "Interrupted", true]);
});

test("a reused pid doesn't keep an old dictation busy", (t) => {
  let now = NOW; const h = make(t, { now: () => now }), id = h.begin({ ts: NOW, pcm, secs: 1 });
  now += 11 * 60_000;
  assert.equal(h.get(id).status, "failed");
});

test("old and surplus entries are pruned, with their recordings", (t) => {
  const h = make(t, { max: 3, days: 7 });
  add(h, NOW - 8 * DAY, "too old");
  const failed = h.begin({ ts: NOW - 6 * DAY, pcm, secs: 1 }); h.update(failed, { status: "failed", error: "x" });
  for (let i = 5; i > 0; i--) add(h, NOW - i * 1000, "n" + i);
  h.prune();
  assert.deepEqual(h.list().map((e) => e.text), ["n1", "n2", "n3"]);
  assert.equal(fs.readdirSync(h.dir).length, 3);
});

test("clear leaves a dictation that is being transcribed", (t) => {
  const h = make(t); add(h, NOW - 5000, "old"); const busy = h.begin({ ts: NOW, pcm, secs: 1 });
  assert.equal(h.clear(), 1);
  assert.deepEqual(h.list().map((e) => e.id), [busy]);
});

test("a deleted entry doesn't come back", (t) => {
  const h = make(t), id = h.begin({ ts: NOW, pcm, secs: 1 });
  assert.equal(h.remove(id), true);
  assert.equal(h.update(id, { status: "ready", text: "late" }), null);
  assert.deepEqual(fs.readdirSync(h.dir), []);
});

test("ids can't reach other files", (t) => {
  const h = make(t); add(h, NOW, "x"); const victim = path.join(h.dir, "..", "secret.json"); fs.writeFileSync(victim, "{}");
  for (const id of ["../secret", "", ".", "1-1/../../secret"]) { assert.equal(h.get(id), null); assert.equal(h.remove(id), false); assert.equal(h.update(id, { text: "x" }), null); }
  assert.ok(fs.existsSync(victim));
});

test("a damaged file is skipped, and foreign files are left alone", (t) => {
  const h = make(t); add(h, NOW, "fine");
  const broken = path.join(h.dir, `${NOW}-77.json`), foreign = path.join(h.dir, "notes.txt");
  fs.writeFileSync(broken, "{"); fs.writeFileSync(foreign, "mine"); fs.utimesSync(broken, 1, 1); fs.utimesSync(foreign, 1, 1);
  assert.deepEqual(h.list().map((e) => e.text), ["fine"]);
  h.prune();
  assert.deepEqual([fs.existsSync(broken), fs.existsSync(foreign)], [false, true]);
});

test("only you can read it", (t) => {
  const h = make(t), id = add(h, NOW, "private");
  assert.equal(fs.statSync(h.dir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(h.dir, id + ".json")).mode & 0o777, 0o600);
});

test("search ignores half-spaces and Arabic letter forms", (t) => {
  const h = make(t); add(h, NOW, "تست‌های کلاس React"); add(h, NOW - 1, "nothing");
  for (const query of ["تست های", "كلاس", "react", "  REACT "]) assert.equal(h.list({ query }).length, 1, query);
  assert.equal(searchable("می‌خوام"), "می خوام");
});
