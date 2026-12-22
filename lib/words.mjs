// Custom words: ~/.config/gemini-dictate/words.txt, one per line, # starts a comment. Edits keep the
// comments and the order of the file, since people also edit it by hand.
import { readConf, writeConf } from "./config.mjs";

const isWord = (line) => { const w = line.trim(); return w && !w.startsWith("#"); };
export const parseWords = (text) => [...new Set((text || "").split("\n").filter(isWord).map((w) => w.trim()))];

export function checkWord(word) {
  const w = String(word ?? "").replace(/\s+/g, " ").trim();
  if (!w) throw new Error("empty word");
  if (w.startsWith("#")) throw new Error("a word can't start with #");
  if (w.length > 80) throw new Error("that's too long for a word (80 characters at most)");
  return w;
}
export function withWord(text, word) {
  const w = checkWord(word); text = text || "";
  if (parseWords(text).includes(w)) return text;
  return text + (text && !text.endsWith("\n") ? "\n" : "") + w + "\n";
}
export const withoutWord = (text, word) => (text || "").split("\n").filter((l) => !(isWord(l) && l.trim() === String(word).trim())).join("\n");

export const words = () => parseWords(readConf("words.txt"));
export const addWord = (w) => writeConf("words.txt", withWord(readConf("words.txt"), w));
export function removeWord(w) {
  if (!words().includes(String(w).trim())) return false;
  writeConf("words.txt", withoutWord(readConf("words.txt"), w)); return true;
}
