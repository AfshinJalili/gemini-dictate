import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_LANGS, langs, parseLangs } from "../lib/config.mjs";
import { cleanupPrompt, defaultPrompt, transcribePrompt } from "../lib/prompt.mjs";
import { checkWord, parseWords, withWord, withoutWord } from "../lib/words.mjs";

const FILE = "# people\nAfshin\n\n# tools\n  Quickshell \nCloud Code";

test("words are read without comments, blanks and duplicates", () => assert.deepEqual(parseWords(FILE + "\nAfshin"), ["Afshin", "Quickshell", "Cloud Code"]));
test("adding keeps the rest of the file", () => {
  assert.equal(withWord(FILE, " useEffect "), FILE + "\nuseEffect\n");
  assert.equal(withWord(FILE, "Quickshell"), FILE);
  assert.equal(withWord(null, "x"), "x\n");
});
test("removing keeps comments", () => {
  assert.equal(withoutWord(FILE, "Quickshell"), "# people\nAfshin\n\n# tools\nCloud Code");
  assert.equal(withoutWord(FILE, "# tools"), FILE);
});
test("bad words are refused", () => { for (const w of ["", "  ", "# x", "x".repeat(81), undefined]) assert.throws(() => checkWord(w)); assert.equal(checkWord("a\nb"), "a b"); });

test("languages are checked and normalized", () => {
  assert.deepEqual(parseLangs("fa-ir, en-US en-us"), ["fa-IR", "en-US"]);
  assert.throws(() => parseLangs("persian!"));
});
test("the default languages are used when none are set", () => { delete process.env.GEMINI_DICTATE_LANGS; process.env.XDG_CONFIG_HOME ??= "/nonexistent"; assert.ok(langs().length); assert.deepEqual(DEFAULT_LANGS, ["fa-IR", "en-US"]); });

test("Persian rules are only in the prompt for Persian speakers", () => {
  assert.match(defaultPrompt(["fa-IR", "en-US"]), /نیم‌فاصله/);
  const de = defaultPrompt(["de-DE", "en-US"]);
  assert.doesNotMatch(de, /[؀-ۿ]/); assert.match(de, /mixes German and English/);
  assert.match(transcribePrompt(["fa-IR", "en-US"], true), /Persian in Persian script/);
  assert.match(transcribePrompt(["en-US"], false), /It is English\./);
});
test("words and the window title reach the cleanup prompt", () => {
  const p = cleanupPrompt({ class: "code", title: "main.py" }, { langs: ["en-US"], words: ["Quickshell"] });
  assert.match(p, /exactly like this.*Quickshell/); assert.match(p, /main\.py/);
});
