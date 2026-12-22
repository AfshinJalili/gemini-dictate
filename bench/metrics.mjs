// Scoring. Kept separate from the runner so it can be tested without audio or a network.

// "file; {terms} here" -> { text, terms }
export function parseReference(s) {
  return { text: s.replace(/[{}]/g, ""), terms: [...s.matchAll(/\{([^}]*)\}/g)].map((m) => m[1]) };
}
export function parseSentences(tsv) {
  return tsv.split("\n").filter((l) => l.trim() && !l.startsWith("#")).map((l, i) => {
    const [id, category, say, ref] = l.split("\t");
    if (!ref) throw new Error(`sentence ${i + 1} needs four tab-separated columns: ${l}`);
    return { id, category, ...parseReference(ref), say: say || parseReference(ref).text };
  });
}

// Spelling variants that aren't recognition errors: Arabic letter forms, Persian digits, vowel
// marks, case, punctuation, and a half-space versus a space.
export function normalize(s) {
  return s.normalize("NFKC").toLowerCase()
    .replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/[أإ]/g, "ا").replace(/ۀ|هٔ/g, "ه")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0)).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[‌‍]/g, " ").replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
const tokens = (s) => { const n = normalize(s); return n ? n.split(" ") : []; };
const letters = (s) => [...normalize(s).replace(/ /g, "")];

export function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

// Is the term there, spelled exactly (case and punctuation too) and not as part of a longer word?
// Persian endings may follow directly: "log" counts in "logها", but not in "login".
export function hasTerm(text, term) {
  const t = text.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));
  for (let at = t.indexOf(term); at !== -1; at = t.indexOf(term, at + 1)) {
    const before = t[at - 1] || " ", after = t.slice(at + term.length);
    if (!/[A-Za-z0-9_/~-]/.test(before) && !/^([A-Za-z0-9_/-]|\.[A-Za-z0-9])/.test(after)) return true;
  }
  return false;
}

export function score(ref, text) {
  const words = tokens(ref.text), chars = letters(ref.text);
  return { wordErrors: editDistance(words, tokens(text)), words: words.length, charErrors: editDistance(chars, letters(text)), chars: chars.length,
    termsRight: ref.terms.filter((t) => hasTerm(text, t)).length, terms: ref.terms.length };
}

const sum = (rows, k) => rows.reduce((n, r) => n + r[k], 0);
const ratio = (rows, a, b) => sum(rows, b) ? sum(rows, a) / sum(rows, b) : NaN;
export const quantile = (xs, q) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN; };

// Totals over all sentences, with a 95% bootstrap interval for the word error rate: with 50
// sentences, small differences between systems mean nothing, and the interval shows that.
export function summarize(rows, { rounds = 2000, seed = 1 } = {}) {
  let s = seed; const random = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  const samples = rows.length ? Array.from({ length: rounds }, () => ratio(rows.map(() => rows[Math.floor(random() * rows.length)]), "wordErrors", "words")) : [];
  return { n: rows.length, wer: ratio(rows, "wordErrors", "words"), low: quantile(samples, 0.025), high: quantile(samples, 0.975),
    cer: ratio(rows, "charErrors", "chars"), terms: ratio(rows, "termsRight", "terms"),
    p50: quantile(rows.map((r) => r.ms), 0.5), p90: quantile(rows.map((r) => r.ms), 0.9) };
}
