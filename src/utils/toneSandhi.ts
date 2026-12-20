export interface SandhiSyllableInput {
  hanzi?: string;
  pinyin: string;
}

export interface SandhiSyllableResult {
  hanzi: string;
  originalPinyin: string;
  expectedPinyin: string;
  basePinyin: string;
  originalTone: 0 | 1 | 2 | 3 | 4;
  effectiveTone: 0 | 1 | 2 | 3 | 4;
  chaoCode: string;
  sandhiApplied: boolean;
  sandhiRule:
    | "none"
    | "t3_plus_t3"
    | "half_t3"
    | "bu_before_t4"
    | "yi_before_t4"
    | "yi_before_t123";
  sandhiNoteVi: string | null;
}

export interface ToneSandhiReport {
  originalPinyin: string;
  expectedPinyinAfterSandhi: string;
  syllables: SandhiSyllableResult[];
  appliedRulesVi: string[];
  hasSandhi: boolean;
}

const TONE_VOWEL_MAP: Record<string, { base: string; tone: 1 | 2 | 3 | 4 }> = {
  ā: { base: "a", tone: 1 },
  á: { base: "a", tone: 2 },
  ǎ: { base: "a", tone: 3 },
  à: { base: "a", tone: 4 },
  ō: { base: "o", tone: 1 },
  ó: { base: "o", tone: 2 },
  ǒ: { base: "o", tone: 3 },
  ò: { base: "o", tone: 4 },
  ē: { base: "e", tone: 1 },
  é: { base: "e", tone: 2 },
  ě: { base: "e", tone: 3 },
  è: { base: "e", tone: 4 },
  ī: { base: "i", tone: 1 },
  í: { base: "i", tone: 2 },
  ǐ: { base: "i", tone: 3 },
  ì: { base: "i", tone: 4 },
  ū: { base: "u", tone: 1 },
  ú: { base: "u", tone: 2 },
  ǔ: { base: "u", tone: 3 },
  ù: { base: "u", tone: 4 },
  ǖ: { base: "ü", tone: 1 },
  ǘ: { base: "ü", tone: 2 },
  ǚ: { base: "ü", tone: 3 },
  ǜ: { base: "ü", tone: 4 },
};

const BASE_TO_TONE_VOWEL: Record<string, [string, string, string, string]> = {
  a: ["ā", "á", "ǎ", "à"],
  o: ["ō", "ó", "ǒ", "ò"],
  e: ["ē", "é", "ě", "è"],
  i: ["ī", "í", "ǐ", "ì"],
  u: ["ū", "ú", "ǔ", "ù"],
  ü: ["ǖ", "ǘ", "ǚ", "ǜ"],
};

const CHAO_BY_TONE: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: "0",
  1: "55",
  2: "35",
  3: "214",
  4: "51",
};

/**
 * Extract tone number (0-4) and tone-stripped base Pinyin from a single syllable.
 */
export function parsePinyinSyllable(raw: string): {
  base: string;
  tone: 0 | 1 | 2 | 3 | 4;
} {
  const lower = raw.trim().toLowerCase();
  let tone: 0 | 1 | 2 | 3 | 4 = 0;
  let base = "";

  for (const ch of lower) {
    const entry = TONE_VOWEL_MAP[ch];
    if (entry) {
      tone = entry.tone;
      base += entry.base;
    } else if (/[a-zü]/.test(ch)) {
      base += ch;
    } else if (ch >= "1" && ch <= "4" && tone === 0) {
      tone = Number(ch) as 1 | 2 | 3 | 4;
    }
  }

  return { base, tone };
}

/**
 * Apply a Mandarin tone mark (1-4, or 0 for neutral) to a base Pinyin syllable
 * following standard Pinyin orthographic placement rules.
 */
export function applyToneToBasePinyin(
  basePinyin: string,
  tone: 0 | 1 | 2 | 3 | 4
): string {
  const lower = basePinyin.toLowerCase();
  if (tone === 0) return lower;

  const replaceAt = (idx: number): string => {
    const ch = lower[idx];
    const variants = BASE_TO_TONE_VOWEL[ch];
    if (!variants) return lower;
    return lower.slice(0, idx) + variants[tone - 1] + lower.slice(idx + 1);
  };

  // Rule 1: 'a' or 'e' always takes the tone mark
  const aIdx = lower.indexOf("a");
  if (aIdx >= 0) return replaceAt(aIdx);
  const eIdx = lower.indexOf("e");
  if (eIdx >= 0) return replaceAt(eIdx);

  // Rule 2: 'ou' places the mark on 'o'
  const ouIdx = lower.indexOf("ou");
  if (ouIdx >= 0) return replaceAt(ouIdx);

  // Rule 3: otherwise place on the last vowel (i, u, ü, o)
  for (let i = lower.length - 1; i >= 0; i--) {
    if (BASE_TO_TONE_VOWEL[lower[i]]) {
      return replaceAt(i);
    }
  }
  return lower;
}

/**
 * Split a concatenated Pinyin string (e.g., "zhīshi", "bù zhīdào", "nǐ hǎo (→ ní hǎo)")
 * into individual syllables matching Hanzi characters when provided.
 */
export function splitPinyinIntoSyllables(
  pinyin: string,
  hanzi?: string
): SandhiSyllableInput[] {
  // Remove any parenthetical sandhi annotations like "(→ ní hǎo)" before computing sandhi
  const cleaned = pinyin
    .replace(/\(.*?\)/g, " ")
    .replace(/[.,!?;:，。！？；：""''—–-]/g, " ")
    .trim();

  const hanziChars = hanzi
    ? Array.from(hanzi).filter((ch) => /[\u4e00-\u9fff]/.test(ch))
    : [];

  const rawWords = cleaned.split(/\s+/).filter(Boolean);
  const syllables: string[] = [];

  // Regex for greedy Mandarin Pinyin syllable segmentation
  const syllableRegex =
    /(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(?:[aāáǎà][io]?|[oōóǒò][u]?|[eēéěè][ir]?|[iīíǐì](?:[aāáǎà][o]?|[eēéěè]|[oōóǒò][u]?|[uūúǔù])?|[uūúǔù](?:[aāáǎà][i]?|[oōóǒò]|[eēéěè]|[iīíǐì])?|[üǖǘǚǜ][eēéěè]?)(?:ng|n(?![aāáǎàoōóǒòeēéěèiīíǐìuūúǔùüǖǘǚǜ])|r(?![aāáǎàoōóǒòeēéěèiīíǐìuūúǔùüǖǘǚǜ]))?/gi;

  for (const word of rawWords) {
    const matches = word.match(syllableRegex)?.filter((m) => m.length > 0) ?? [];
    if (matches.length > 0) {
      syllables.push(...matches);
    } else {
      syllables.push(word);
    }
  }

  return syllables.map((py, idx) => ({
    hanzi: hanziChars[idx] || "",
    pinyin: py,
  }));
}

/**
 * Mandarin Tone Sandhi Pre-Processor:
 * 1. T3 + T3 -> T2 + T3 (35 + 214)
 * 2. Half-Third Tone: T3 + T1/T2/T4 -> 21 + T1/T2/T4
 * 3. 不 (bù): before T4 -> bú (35)
 * 4. 一 (yī): before T4 -> yí (35); before T1/T2/T3 -> yì (51)
 */
export function applyMandarinToneSandhi(
  syllables: SandhiSyllableInput[]
): ToneSandhiReport {
  const parsed = syllables.map((s) => {
    const { base, tone } = parsePinyinSyllable(s.pinyin);
    return {
      hanzi: s.hanzi || "",
      originalPinyin: s.pinyin.trim(),
      base,
      originalTone: tone,
    };
  });

  const results: SandhiSyllableResult[] = parsed.map((p) => ({
    hanzi: p.hanzi,
    originalPinyin: p.originalPinyin,
    expectedPinyin:
      p.originalTone > 0
        ? applyToneToBasePinyin(p.base, p.originalTone)
        : p.originalPinyin.toLowerCase(),
    basePinyin: p.base,
    originalTone: p.originalTone,
    effectiveTone: p.originalTone,
    chaoCode: CHAO_BY_TONE[p.originalTone],
    sandhiApplied: false,
    sandhiRule: "none",
    sandhiNoteVi: null,
  }));

  const appliedRulesVi: string[] = [];

  for (let i = 0; i < results.length - 1; i++) {
    const curr = results[i];
    const next = results[i + 1];

    // Rule 3: 不 (bù) before Tone 4 -> bú (35)
    const isBu =
      curr.hanzi === "不" ||
      (curr.basePinyin === "bu" && curr.originalTone === 4 && !curr.hanzi);
    if (isBu && next.originalTone === 4) {
      curr.effectiveTone = 2;
      curr.expectedPinyin = applyToneToBasePinyin("bu", 2);
      curr.chaoCode = "35";
      curr.sandhiApplied = true;
      curr.sandhiRule = "bu_before_t4";
      curr.sandhiNoteVi = `Biến điệu 不 trước thanh 4: ${curr.originalPinyin} → bú (35)`;
      appliedRulesVi.push(curr.sandhiNoteVi);
      continue;
    }

    // Rule 4: 一 (yī) before Tone 4 -> yí (35); before Tone 1/2/3 -> yì (51)
    const isYi =
      curr.hanzi === "一" ||
      (curr.basePinyin === "yi" && curr.originalTone === 1 && !curr.hanzi);
    if (isYi) {
      if (next.originalTone === 4) {
        curr.effectiveTone = 2;
        curr.expectedPinyin = applyToneToBasePinyin("yi", 2);
        curr.chaoCode = "35";
        curr.sandhiApplied = true;
        curr.sandhiRule = "yi_before_t4";
        curr.sandhiNoteVi = `Biến điệu 一 trước thanh 4: ${curr.originalPinyin} → yí (35)`;
        appliedRulesVi.push(curr.sandhiNoteVi);
        continue;
      }
      if (
        next.originalTone === 1 ||
        next.originalTone === 2 ||
        next.originalTone === 3
      ) {
        curr.effectiveTone = 4;
        curr.expectedPinyin = applyToneToBasePinyin("yi", 4);
        curr.chaoCode = "51";
        curr.sandhiApplied = true;
        curr.sandhiRule = "yi_before_t123";
        curr.sandhiNoteVi = `Biến điệu 一 trước thanh ${next.originalTone}: ${curr.originalPinyin} → yì (51)`;
        appliedRulesVi.push(curr.sandhiNoteVi);
        continue;
      }
    }

    // Rule 1: Tone 3 + Tone 3 -> Tone 2 + Tone 3 (35 + 214)
    if (curr.originalTone === 3 && next.originalTone === 3) {
      curr.effectiveTone = 2;
      curr.expectedPinyin = applyToneToBasePinyin(curr.basePinyin, 2);
      curr.chaoCode = "35";
      curr.sandhiApplied = true;
      curr.sandhiRule = "t3_plus_t3";
      curr.sandhiNoteVi = `Biến điệu 3+3 → 2+3: ${curr.originalPinyin} ${next.originalPinyin} → ${curr.expectedPinyin} ${next.expectedPinyin} (35 + 214)`;
      appliedRulesVi.push(curr.sandhiNoteVi);
      continue;
    }

    // Rule 2: Half-Third Tone (3 + 1/2/4 -> 21 + 1/2/4)
    if (
      curr.originalTone === 3 &&
      (next.originalTone === 1 ||
        next.originalTone === 2 ||
        next.originalTone === 4)
    ) {
      curr.effectiveTone = 3;
      curr.chaoCode = "21";
      curr.sandhiApplied = true;
      curr.sandhiRule = "half_t3";
      curr.sandhiNoteVi = `Nửa thanh 3 trước thanh ${next.originalTone}: ${curr.originalPinyin} giữ đáy trầm (21), không vút lên 4`;
      appliedRulesVi.push(curr.sandhiNoteVi);
    }
  }

  return {
    originalPinyin: results.map((r) => r.originalPinyin).join(" "),
    expectedPinyinAfterSandhi: results.map((r) => r.expectedPinyin).join(" "),
    syllables: results,
    appliedRulesVi,
    hasSandhi: appliedRulesVi.length > 0,
  };
}

/**
 * Convenience wrapper accepting raw Hanzi and Pinyin strings.
 */
export function preprocessMandarinSandhi(
  hanzi: string,
  pinyin: string
): ToneSandhiReport {
  const syllables = splitPinyinIntoSyllables(pinyin, hanzi);
  return applyMandarinToneSandhi(syllables);
}
