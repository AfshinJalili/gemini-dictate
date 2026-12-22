// The real program from key press to paste, with a pretend desktop and Gemini.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { desktop, fakeGemini, until } from "./helpers.mjs";

test("dictates, pastes, restores the clipboard and remembers the text", async (t) => {
  const api = await fakeGemini(t, { live: "use effect", clean: () => "useEffect" }), d = desktop(t, api);
  await d.cli("words", "add", "Quickshell");
  d.setClip("what I copied before");
  await d.dictate();
  assert.deepEqual(d.typed(), ["-M ctrl v -m ctrl|useEffect"]);
  assert.equal(d.clip(), "what I copied before");
  const s = await d.state(), [e] = s.history;
  assert.equal(s.history.length, 1);
  assert.deepEqual([e.text, e.raw, e.status, e.app, e.audio], ["useEffect", "use effect", "pasted", "firefox", undefined]);
  assert.equal(d.status(), "idle");
  assert.ok(api.audioBytes > 32000);
  assert.deepEqual(api.setups[0].inputAudioTranscription, { languageCodes: ["fa-IR", "en-US"], customVocabulary: ["Quickshell"] });
  assert.doesNotMatch(d.log(), /useEffect|use effect/, "the log never contains your text");
});

test("terminals get Ctrl+Shift+V", async (t) => {
  const d = desktop(t, await fakeGemini(t)); d.window({ address: "0x1", class: "com.mitchellh.ghostty", title: "" });
  await d.dictate();
  assert.match(d.typed()[0], /^-M ctrl -M shift v/);
});

test("with no focused window the text stays on the clipboard", async (t) => {
  const d = desktop(t, await fakeGemini(t, { live: "don't lose me" })); d.window({}); d.setClip("old");
  await d.dictate();
  assert.equal(d.clip(), "don't lose me");
  assert.equal((await d.state()).history[0].status, "copied");
});

test("if the paste keys can't be sent the text stays on the clipboard", async (t) => {
  const d = desktop(t, await fakeGemini(t, { live: "still here" })); d.flag("no-wtype"); d.setClip("old");
  await d.dictate();
  assert.equal(d.clip(), "still here");
  assert.equal((await d.state()).history[0].status, "copied");
});

test("a dead live session falls back to a regular request", async (t) => {
  const d = desktop(t, await fakeGemini(t, { live: null, batch: "from the recording" }));
  await d.dictate();
  assert.match(d.typed()[0], /from the recording/);
});

test("when Gemini is unreachable the recording is kept and can be retried", async (t) => {
  const api = await fakeGemini(t, { live: null, batch: null }), d = desktop(t, api);
  await d.dictate();
  let [e] = (await d.state()).history;
  assert.deepEqual([e.status, e.audio, d.status(), d.typed().length], ["failed", true, "error", 0]);
  assert.equal((await d.cli("history", "retry", e.id)).code, 1);
  assert.equal((await d.state()).history[0].audio, true, "still there after another failure");
  api.opts.live = "back online";
  const r = await d.cli("history", "retry", e.id);
  assert.equal(r.out.trim(), "back online");
  [e] = (await d.state()).history;
  assert.deepEqual([e.status, e.text, e.audio], ["ready", "back online", undefined]);
  await d.cli("history", "paste", e.id);
  assert.match(d.typed()[0], /back online/);
});

test("the raw text is used when cleanup fails", async (t) => {
  const d = desktop(t, await fakeGemini(t, { live: "raw only", clean: null }));
  await d.dictate();
  assert.match(d.typed()[0], /raw only/);
});

test("cancelled and silent dictations leave nothing in the history", async (t) => {
  const d = desktop(t, await fakeGemini(t, { live: "" }));
  await d.dictate("cancel");
  d.flag("silent"); await d.dictate();
  assert.deepEqual((await d.state()).history, []);
  assert.deepEqual(d.typed(), []);
});

test("switched off, the key does nothing", async (t) => {
  const d = desktop(t, await fakeGemini(t));
  assert.match((await d.cli("enabled", "off")).out, /off/);
  await d.cli("start"); await d.cli("toggle"); await new Promise((r) => setTimeout(r, 300));
  assert.equal(d.log(), ""); assert.equal(d.status(), "off");
  await d.cli("enabled", "toggle"); assert.equal(d.status(), "idle");
});

test("with history off nothing is saved, and paste-last still works", async (t) => {
  const d = desktop(t, await fakeGemini(t, { live: "off the record" })); await d.cli("history", "off");
  assert.equal(fs.existsSync(d.file("conf", "gemini-dictate", "history")), true);
  await d.dictate();
  assert.equal(fs.existsSync(d.file("state", "gemini-dictate")), false);
  await d.cli("paste-last");
  assert.equal(d.typed().length, 2);
});

test("clearing the history also forgets the last dictation", async (t) => {
  const d = desktop(t, await fakeGemini(t)); await d.dictate();
  await d.cli("history", "clear");
  assert.deepEqual((await d.state()).history, []);
  assert.deepEqual(fs.readdirSync(d.file("run")).filter((n) => n.includes("last")), []);
  assert.equal((await d.cli("paste-last")).code, 1);
});

test("a second dictation can start while the first is cleaning up, and they paste in order", async (t) => {
  const api = await fakeGemini(t, { live: "first" }), d = desktop(t, api, { GEMINI_DICTATE_POSTPROCESS: "off" });
  await d.cli("start"); await until(() => d.status() === "recording"); await new Promise((r) => setTimeout(r, 400)); await d.cli("stop");
  await d.cli("start"); await until(() => d.status() === "recording"); await new Promise((r) => setTimeout(r, 400)); api.opts.live = "second"; await d.cli("stop");
  await d.idle(); await until(() => d.typed().length === 2, "both pastes");
  assert.deepEqual(d.typed().map((l) => l.split("|")[1]), ["first", "second"]);
});

test("the API key is never part of the panel's data", async (t) => {
  const d = desktop(t, null, { GEMINI_API_KEY: "AIza-very-secret" });
  assert.doesNotMatch(JSON.stringify(await d.state()), /very-secret/);
});

// ---------------------------------------------------------------- opening the microphone early
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const leftovers = (d) => fs.readdirSync(d.file("run")).filter((n) => /\.arm$|\.pcm$/.test(n));
const running = (pid) => { try { return !/^\d+ \(.*\) Z/.test(fs.readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return false; } };
const armedPid = (d) => +fs.readFileSync(d.file("run", "gemini-dictate.arm"), "utf8").split(" ")[0];

test("what you say before the hold is confirmed is part of the dictation", async (t) => {
  const api = await fakeGemini(t, { live: "first words" }), d = desktop(t, api);
  await d.cli("arm"); const pid = armedPid(d);
  await wait(400);
  assert.equal(d.status(), null, "nothing is shown yet");
  await d.dictate();
  const lead = +d.log().match(/started, (\d+) ms/)[1];
  assert.ok(lead > 500, `${lead} ms of audio were there already`);
  assert.match(d.typed()[0], /first words/);
  assert.deepEqual(leftovers(d), []); assert.equal(running(pid), false);
});

test("`start` alone also records before Node is up", async (t) => {
  const d = desktop(t, await fakeGemini(t));
  await d.dictate();
  assert.ok(+d.log().match(/started, (\d+) ms/)[1] > 0);
  assert.deepEqual(leftovers(d), []);
});

test("a key that was meant for something else leaves no trace", async (t) => {
  const api = await fakeGemini(t), d = desktop(t, api);
  for (const release of ["disarm", "stop", "cancel"]) {
    await d.cli("arm"); const pid = armedPid(d); await wait(100); await d.cli(release);
    await until(() => !running(pid), `the recording to end after ${release}`);
    assert.deepEqual(leftovers(d), []);
  }
  assert.equal(d.log(), ""); assert.equal(api.setups.length, 0); assert.deepEqual((await d.state()).history, []);
});

test("a lost key release doesn't leave the microphone open", async (t) => {
  const d = desktop(t, await fakeGemini(t));
  await d.cli("arm"); const pid = armedPid(d);
  await until(() => !running(pid), "the recording to end by itself", 6000);
  assert.deepEqual(leftovers(d), []);
});

test("`disarm` doesn't touch a dictation that has started", async (t) => {
  const d = desktop(t, await fakeGemini(t, { live: "still here" }));
  await d.cli("arm"); await d.cli("start"); await d.cli("disarm");
  await until(() => d.status() === "recording"); await wait(300);
  await d.cli("disarm"); await d.cli("stop"); await d.idle();
  assert.match(d.typed()[0], /still here/);
});

test("switched off, the microphone stays closed", async (t) => {
  const d = desktop(t, await fakeGemini(t)); await d.cli("enabled", "off");
  await d.cli("arm");
  assert.deepEqual(leftovers(d), []);
});
