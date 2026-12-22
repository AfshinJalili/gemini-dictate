import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { editDistance, hasTerm, normalize, parseReference, parseSentences, score, summarize } from "../bench/metrics.mjs";

test("edit distance", () => { assert.equal(editDistance([..."kitten"], [..."sitting"]), 3); assert.equal(editDistance([], ["a"]), 1); });
test("spelling variants aren't errors", () => {
  assert.equal(normalize("كتابِ مي‌خوانم، ۱۲۳!"), normalize("کتاب می خوانم 123"));
  assert.equal(normalize("Let’s GO."), "lets go");
});
test("terms have to be exact", () => {
  assert.ok(hasTerm("باز کن src/main.py.", "src/main.py")); assert.ok(hasTerm("logها رو", "log")); assert.ok(hasTerm("پورت ۳۰۰۰", "3000"));
  for (const [text, term] of [["login", "log"], ["Src/main.py", "src/main.py"], ["api/src/main.py", "src/main.py"], ["main.pyc", "main.py"], [".env.local", ".env"], ["30001", "3000"]]) assert.ok(!hasTerm(text, term), text);
});
test("scoring", () => {
  const ref = parseReference("یه {component} برای {Login} بساز.");
  assert.deepEqual(score(ref, ref.text), { wordErrors: 0, words: 5, charErrors: 0, chars: 24, termsRight: 2, terms: 2 });
  const bad = score(ref, "یه کامپوننت برای login بساز"); assert.deepEqual([bad.wordErrors, bad.termsRight], [1, 0]);
});
test("summary adds up errors over all words, with an interval around the rate", () => {
  const row = (e) => ({ wordErrors: e, words: 10, charErrors: e, chars: 50, termsRight: 1, terms: 2, ms: 100 * e });
  const r = summarize([row(0), row(1), row(2), row(5)]);
  assert.equal(r.wer, 0.2); assert.equal(r.terms, 0.5); assert.ok(r.low < 0.2 && r.high > 0.2); assert.deepEqual(summarize([row(1)]), summarize([row(1)]));
  assert.ok(Number.isNaN(summarize([]).wer));
});
test("the sentence list is well-formed", () => {
  const s = parseSentences(fs.readFileSync(new URL("../bench/sentences.tsv", import.meta.url), "utf8"));
  assert.equal(s.length, 50); assert.equal(new Set(s.map((x) => x.id)).size, 50);
  for (const x of s) { assert.ok(!/[{}]/.test(x.text + x.say), x.id); for (const t of x.terms) assert.ok(hasTerm(x.text, t), `${x.id}: ${t}`); }
});
