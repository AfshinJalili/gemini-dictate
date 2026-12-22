import fs from "node:fs";
import { LAST_TXT, OUTPUT, log } from "./config.mjs";
import { activeWindow, pasteKeys, run, sleep } from "./system.mjs";

const keepLast = (text) => { try { fs.writeFileSync(LAST_TXT, text, { mode: 0o600 }); } catch {} };
export const copy = async (text) => (await run("wl-copy", [], { input: text })).code === 0;

async function readClipboard() {
  const types = await run("wl-paste", ["-l"], { capture: true, timeout: 1000 });
  if (types.code !== 0 || !/^(text\/plain|UTF8_STRING|STRING|TEXT)/m.test(types.out)) return null; // empty, or an image etc.: nothing we can restore
  const r = await run("wl-paste", ["-n", "-t", "text/plain;charset=utf-8"], { capture: true, timeout: 1000 });
  return r.code === 0 ? r.out : null;
}
// ---------------------------------------------------------------- inserting text
// Clipboard + Ctrl+V (Ctrl+Shift+V in terminals). The old text clipboard is put back afterwards,
// but only if nothing else has been copied since. The text is always kept for `paste-last`.
// Returns "pasted", "copied" (it is only on the clipboard) or "failed".
export async function insertText(text) {
  keepLast(text);
  if (OUTPUT === "type" && (await run("wtype", ["--", text], { timeout: 10000 })).code === 0) return "pasted";
  const prev = OUTPUT === "clipboard" ? null : await readClipboard();
  if (!(await copy(text))) { log("wl-copy failed"); return "failed"; }
  if (OUTPUT === "clipboard") return "copied";
  const win = await activeWindow();
  await sleep(40);
  const r = await run("wtype", pasteKeys(win.class));
  if (r.code !== 0) { log(`paste failed: wtype exit ${r.code}`); return "copied"; }
  // No window has the focus, so the paste most likely went nowhere. (A launcher or another layer
  // may still have taken it, so the keys are sent anyway.) Keep the text on the clipboard.
  if (win.known && !win.address) { log("no focused window: left the text on the clipboard"); return "copied"; }
  if (prev !== null && prev !== text) {
    await sleep(700); // let the app read the clipboard first; Electron apps can be slow
    if ((await readClipboard()) === text) await copy(prev);
  }
  return "pasted";
}

// ---- Streaming: type the transcript into the focused box while you talk (off by default) ----
// The live preview is pasted (wtype drops Persian letters) and corrected with BackSpace. To keep the
// BackSpace count exact, the preview leaves out characters editors may delete together with a
// neighbour (ZWNJ/ZWJ, Arabic diacritics, emoji). On release, the preview's tail is replaced with the
// final (post-processed) text. If the focused window changes, typing stops and the final text is
// only copied to the clipboard, so nothing is ever deleted in the wrong window. Needs Hyprland or Sway.
const previewSafe = (t) => t.replace(/[‌‍ً-ٰٟۖ-ۭ︀-️]/g, "").replace(/[\u{10000}-\u{10ffff}]/gu, "").replace(/\s+/g, " ");
export async function makeStreamer() {
  const win = await activeWindow();
  if (!win.address) return null; // unknown compositor or no window: no focus guard, so don't stream
  const keys = pasteKeys(win.class);
  const prevClip = await readClipboard();
  let shown = "", target = "", busy = false, dead = false, timer = null;
  const sameWindow = async () => { const w = await activeWindow(); return w.address && w.address === win.address; };
  async function apply(next, final = false) {
    if (dead) return;
    if (!(await sameWindow())) { dead = true; log("stream: focus changed, stopped typing"); return; }
    let i = 0; while (i < shown.length && i < next.length && shown[i] === next[i]) i++;
    const del = shown.length - i, add = next.slice(i);
    if (del > 0) await run("wtype", Array(del).fill(["-k", "BackSpace"]).flat(), { timeout: 3000 + del * 20 });
    if (add) { await run("wl-copy", ["--sensitive"], { input: add }); await sleep(40); await run("wtype", keys); await sleep(final ? 150 : 90); }
    shown = final ? "" : next;
  }
  async function pump() {
    if (busy) return; busy = true;
    try { while (!dead && target !== shown) await apply(target); } finally { busy = false; }
  }
  return {
    update(text) { target = previewSafe(text).trimStart(); if (!timer) timer = setTimeout(() => { timer = null; pump(); }, 250); },
    // Replace the preview with the final text; returns the same as insertText.
    async finish(finalText) {
      clearTimeout(timer); timer = null;
      while (busy) await sleep(20);
      keepLast(finalText);
      if (!dead && (await sameWindow())) await apply(finalText, true); else dead = true;
      if (dead) return (await copy(finalText)) ? "copied" : "failed";
      if (prevClip !== null) { await sleep(700); if ((await readClipboard()) === finalText) await copy(prevClip); }
      return "pasted";
    },
    async discard() { clearTimeout(timer); timer = null; while (busy) await sleep(20); if (!dead && shown && (await sameWindow())) await apply("", false); },
  };
}

