import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeStudentStrengthsWeaknesses,
  classifyPhoneticScore,
  computeClassAverageByGroup,
  computeContourDeviation,
  computeLevelAndProgress,
  computeOverallPronunciationScore,
  validateAssignmentInput,
} from "./phonetics";
import type { StudentRecord } from "../types";

test("classifyPhoneticScore categorizes strong, moderate, weak thresholds accurately", () => {
  assert.equal(classifyPhoneticScore(90), "strong");
  assert.equal(classifyPhoneticScore(85), "strong");
  assert.equal(classifyPhoneticScore(78), "moderate");
  assert.equal(classifyPhoneticScore(72), "moderate");
  assert.equal(classifyPhoneticScore(64), "weak");
});

test("computeOverallPronunciationScore weights accuracy 40%, tone 35%, fluency 25%", () => {
  assert.equal(computeOverallPronunciationScore(80, 80, 100), 88);
  assert.equal(computeOverallPronunciationScore(120, -10, 50), 55);
});

test("analyzeStudentStrengthsWeaknesses identifies strongest and weakest phonetic error groups", () => {
  const result = analyzeStudentStrengthsWeaknesses({
    g1: 92,
    g2: 65,
    g3: 81,
    g4: 74,
  });
  assert.equal(result.strongest.groupId, "g1");
  assert.equal(result.strongest.level, "strong");
  assert.equal(result.weakest.groupId, "g2");
  assert.equal(result.weakest.level, "weak");
  assert.ok(result.recommendedFocusLabel.includes("bật hơi"));
});

test("computeContourDeviation measures average F0 T-value distance", () => {
  const dev = computeContourDeviation([5, 5, 5, 5], [4, 4, 5, 5]);
  assert.equal(dev, 0.5);
  assert.equal(computeContourDeviation([], [1, 2]), 0);
});

test("computeLevelAndProgress calculates XP level and percentage properly", () => {
  const lv1 = computeLevelAndProgress(60);
  assert.equal(lv1.level, 1);
  assert.equal(lv1.xpInLevel, 60);
  assert.equal(lv1.percent, 50);

  const lv3 = computeLevelAndProgress(270);
  assert.equal(lv3.level, 3);
  assert.equal(lv3.xpInLevel, 30);
  assert.equal(lv3.percent, 25);
});

test("computeClassAverageByGroup computes accurate per-group averages", () => {
  const sample = [
    { groupScores: { g1: 90, g2: 70, g3: 80, g4: 60 } },
    { groupScores: { g1: 80, g2: 90, g3: 70, g4: 80 } },
  ] as StudentRecord[];
  const avg = computeClassAverageByGroup(sample);
  assert.deepEqual(avg, { g1: 85, g2: 80, g3: 75, g4: 70 });
});

test("validateAssignmentInput enforces required fields", () => {
  assert.ok(
    validateAssignmentInput({ title: "ab", targetHanzi: "你好", targetPinyin: "nǐ hǎo", dueDate: "20/12" })
  );
  assert.ok(
    validateAssignmentInput({ title: "Bài tập 1", targetHanzi: "", targetPinyin: "nǐ hǎo", dueDate: "20/12" })
  );
  assert.equal(
    validateAssignmentInput({
      title: "Luyện âm bật hơi p/b",
      targetHanzi: "爸爸不怕",
      targetPinyin: "Bàba bù pà",
      dueDate: "22/12",
    }),
    null
  );
});
