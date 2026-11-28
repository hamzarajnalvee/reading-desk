// Spot extracts that turned into letter salad (common with scanned PDFs and complex layouts).
// We never rewrite the source's words — we only warn, so the reader can open the original or paste instead.

const VOWELS = /[aeiouy]/gi;
const CONSONANT_RUN = /[bcdfghjklmnpqrstvwxz]{7,}/i;
const GARBLED_TOKEN = /^[bcdfghjklmnpqrstvwxz]{6,}$/i;

/** A single token that looks like decoy PDF text (e.g. AHDHDIKKSBH). */
export function isGarbledToken(token: string): boolean {
  const t = token.replace(/[^A-Za-z]/g, "");
  if (t.length < 6) return false;
  if (GARBLED_TOKEN.test(t)) return true;
  const vowelCount = (t.match(VOWELS) || []).length;
  // Real English words rarely stay under ~20% vowels once they're this long.
  return vowelCount / t.length < 0.2;
}

/** How much of the text looks unreadable (0 = fine, 1 = nonsense). */
export function garbledScore(text: string): number {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length < 40) return 0;
  const letters = cleaned.replace(/[^A-Za-z]/g, "");
  if (letters.length < 30) return 0;

  const tokens = cleaned.split(/[^A-Za-z]+/).filter((t) => t.length >= 3);
  if (!tokens.length) return 0;
  const garbled = tokens.filter(isGarbledToken).length;
  const consonantHeavy = CONSONANT_RUN.test(letters) ? 0.25 : 0;
  const vowelRatio = (letters.match(/[aeiouy]/gi) || []).length / letters.length;
  const lowVowels = vowelRatio < 0.18 ? (0.18 - vowelRatio) / 0.18 : 0;
  const spaceRatio = (cleaned.match(/\s/g) || []).length / cleaned.length;
  const fewSpaces = cleaned.length > 80 && spaceRatio < 0.06 ? 0.35 : 0;
  const tokenScore = Math.min(1, garbled / Math.max(4, tokens.length * 0.15));
  return Math.min(1, tokenScore * 0.55 + consonantHeavy + lowVowels * 0.4 + fewSpaces);
}

const WARN =
  "This text looks garbled — the file may be a scan or a complex layout. Open the original, or paste the text yourself.";

/** Warning copy when an extract looks like letter salad; undefined when it reads fine. */
export function textQualityWarning(text: string): string | undefined {
  return garbledScore(text) >= 0.45 ? WARN : undefined;
}

/** Prefer an existing short-extraction warning; otherwise flag garbled text. */
export function mergeExtractWarning(text: string, existing?: string): string | undefined {
  return existing || textQualityWarning(text);
}
