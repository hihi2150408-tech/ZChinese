import test from "node:test";
import assert from "node:assert/strict";
import {
  applyMandarinToneSandhi,
  applyToneToBasePinyin,
  parsePinyinSyllable,
  preprocessMandarinSandhi,
} from "./toneSandhi";

test("parsePinyinSyllable and applyToneToBasePinyin handle standard tone placement", () => {
  assert.deepEqual(parsePinyinSyllable("zhī"), { base: "zhi", tone: 1 });
  assert.deepEqual(parsePinyinSyllable("lǚ"), { base: "lü", tone: 3 });
  assert.equal(applyToneToBasePinyin("hao", 3), "hǎo");
  assert.equal(applyToneToBasePinyin("dui", 4), "duì");
  assert.equal(applyToneToBasePinyin("gou", 2), "góu");
});

test("Rule 1: Tone 3 + Tone 3 transforms to Tone 2 + Tone 3 (35 + 214)", () => {
  const res = preprocessMandarinSandhi("你好", "nǐ hǎo (→ ní hǎo)");
  assert.equal(res.expectedPinyinAfterSandhi, "ní hǎo");
  assert.equal(res.syllables[0].effectiveTone, 2);
  assert.equal(res.syllables[0].chaoCode, "35");
  assert.equal(res.syllables[1].effectiveTone, 3);
  assert.equal(res.syllables[1].chaoCode, "214");
  assert.equal(res.syllables[0].sandhiRule, "t3_plus_t3");
  assert.equal(res.hasSandhi, true);
});

test("Rule 2: Half-Third Tone (3 + 1/2/4 -> 21 + 1/2/4)", () => {
  const res = preprocessMandarinSandhi("请客", "qǐngkè");
  assert.equal(res.syllables[0].effectiveTone, 3);
  assert.equal(res.syllables[0].chaoCode, "21");
  assert.equal(res.syllables[0].sandhiRule, "half_t3");
  assert.equal(res.syllables[1].chaoCode, "51");
  assert.equal(res.hasSandhi, true);
});

test("Rule 3: 不 (bù) before Tone 4 becomes bú (35), unchanged before Tone 1", () => {
  const buDui = applyMandarinToneSandhi([
    { hanzi: "不", pinyin: "bù" },
    { hanzi: "对", pinyin: "duì" },
  ]);
  assert.equal(buDui.expectedPinyinAfterSandhi, "bú duì");
  assert.equal(buDui.syllables[0].chaoCode, "35");
  assert.equal(buDui.syllables[0].sandhiRule, "bu_before_t4");

  const buZhidao = preprocessMandarinSandhi("不知道", "bù zhīdào");
  assert.equal(buZhidao.syllables[0].expectedPinyin, "bù");
  assert.equal(buZhidao.syllables[0].sandhiRule, "none");
});

test("Rule 4: 一 (yī) before Tone 4 becomes yí (35); before Tone 1/2/3 becomes yì (51)", () => {
  const yiDing = applyMandarinToneSandhi([
    { hanzi: "一", pinyin: "yī" },
    { hanzi: "定", pinyin: "dìng" },
  ]);
  assert.equal(yiDing.expectedPinyinAfterSandhi, "yí dìng");
  assert.equal(yiDing.syllables[0].chaoCode, "35");
  assert.equal(yiDing.syllables[0].sandhiRule, "yi_before_t4");

  const yiTian = applyMandarinToneSandhi([
    { hanzi: "一", pinyin: "yī" },
    { hanzi: "天", pinyin: "tiān" },
  ]);
  assert.equal(yiTian.expectedPinyinAfterSandhi, "yì tiān");
  assert.equal(yiTian.syllables[0].chaoCode, "51");
  assert.equal(yiTian.syllables[0].sandhiRule, "yi_before_t123");

  const yiQi = applyMandarinToneSandhi([
    { hanzi: "一", pinyin: "yī" },
    { hanzi: "起", pinyin: "qǐ" },
  ]);
  assert.equal(yiQi.expectedPinyinAfterSandhi, "yì qǐ");
  assert.equal(yiQi.syllables[0].chaoCode, "51");
});
