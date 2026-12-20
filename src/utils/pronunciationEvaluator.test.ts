import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDeterministicDemoEvaluation,
  computeHybridOverallScore,
  normalizeAndVerifyHybridJson,
} from "./pronunciationEvaluator";
import { PRACTICE_ITEMS } from "../data/seedData";

test("computeHybridOverallScore enforces exact Module 4 weighted formula", () => {
  // 0.30*80 + 0.25*90 + 0.30*70 + 0.15*100 = 24 + 22.5 + 21 + 15 = 82.5 -> 83
  assert.equal(
    computeHybridOverallScore({ initial: 80, final: 90, tone: 70, fluency: 100 }, true),
    83
  );
  // Invalid speech must be capped at <= 25 even if raw sub_scores were inflated
  assert.equal(
    computeHybridOverallScore({ initial: 80, final: 80, tone: 80, fluency: 80 }, false),
    25
  );
});

test("normalizeAndVerifyHybridJson recalculates overall_score and preserves schema fields", () => {
  const normalized = normalizeAndVerifyHybridJson(
    {
      is_valid_speech: true,
      heard_hanzi: "姿势",
      heard_pinyin: "zīshì",
      expected_pinyin_after_sandhi: "zhī shi",
      sub_scores: { initial: 52, final: 88, tone: 84, fluency: 80 },
      overall_score: 99, // Wrong value from LLM should be overridden by formula
      syllables: [
        {
          hanzi: "知",
          expected_pinyin: "zhī",
          heard_pinyin: "zī",
          initial_score: 52,
          final_score: 88,
          tone_score: 84,
          status: "red",
          error_type: "flat_tongue",
          short_note: "Đầu lưỡi bị phẳng, nghe gần giống zī",
        },
      ],
      primary_error_group: "g1",
      articulatory_diagnosis_vi: {
        strength: "Vận mẫu và thanh 1 ổn định.",
        root_cause: "Giao thoa âm s/x tiếng Việt khiến đầu lưỡi không uốn cong.",
        step_by_step_fix: ["Bước 1", "Bước 2", "Bước 3"],
      },
    },
    "zhī shi",
    "g1"
  );

  // 0.30*52 + 0.25*88 + 0.30*84 + 0.15*80 = 15.6 + 22 + 25.2 + 12 = 74.8 -> 75
  assert.equal(normalized.overall_score, 75);
  assert.equal(normalized.syllables[0].error_type, "flat_tongue");
  assert.equal(normalized.articulatory_diagnosis_vi.step_by_step_fix.length, 3);
});

test("buildDeterministicDemoEvaluation produces consistent Module 4 output without randomness", () => {
  const drill = PRACTICE_ITEMS.find((p) => p.id === "p7")!; // 你好 (3+3 -> 2+3)
  const a = buildDeterministicDemoEvaluation(drill, "mid");
  const b = buildDeterministicDemoEvaluation(drill, "mid");
  assert.deepEqual(a.hybrid, b.hybrid);
  assert.equal(a.hybrid.expected_pinyin_after_sandhi, "ní hǎo");
  assert.equal(
    a.hybrid.overall_score,
    computeHybridOverallScore(a.hybrid.sub_scores, true)
  );
});
