import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeVadAndSnr,
  computeDdtwScore,
  computeSpectralCentroidHz,
  downsampleLinear,
  encodeWav16kMono,
  estimateYinPitchFrame,
  extractAcousticFeatures,
  medianFilter3,
  normalizeToChao5Level,
  resampleCurve,
} from "./acousticEngine";

function makeSine(
  freqHz: number,
  durationSec: number,
  sampleRate = 16000,
  amplitude = 0.5
): Float32Array {
  const len = Math.round(durationSec * sampleRate);
  const arr = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    arr[i] = amplitude * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return arr;
}

function concatFloat32(parts: Float32Array[]): Float32Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Float32Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

test("downsampleLinear converts 48 kHz to 16 kHz accurately", () => {
  const src = makeSine(440, 0.5, 48000, 0.5);
  const ds = downsampleLinear(src, 48000, 16000);
  assert.equal(ds.length, 8000);
  assert.ok(Math.abs(ds[0] - src[0]) < 1e-5);
});

test("encodeWav16kMono builds valid 44-byte RIFF PCM WAV header", () => {
  const samples = new Float32Array([0, 0.5, -0.5, 1.0]);
  const buf = encodeWav16kMono(samples, 16000);
  assert.equal(buf.byteLength, 44 + samples.length * 2);
  const view = new DataView(buf);
  const riff = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3)
  );
  const wave = String.fromCharCode(
    view.getUint8(8),
    view.getUint8(9),
    view.getUint8(10),
    view.getUint8(11)
  );
  assert.equal(riff, "RIFF");
  assert.equal(wave, "WAVE");
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 1); // Mono
  assert.equal(view.getUint32(24, true), 16000); // 16 kHz
  assert.equal(view.getUint16(34, true), 16); // 16-bit
});

test("VAD & SNR Quality Gate rejects short speech (<0.25s), low SNR (<12 dB), and clipping (>5%)", () => {
  // 1. Too short (< 0.25s)
  const silence = makeSine(200, 0.3, 16000, 0.002);
  const shortBurst = makeSine(220, 0.14, 16000, 0.35);
  const shortSig = concatFloat32([silence, shortBurst, silence]);
  const shortGate = analyzeVadAndSnr(shortSig, 16000);
  assert.equal(shortGate.passed, false);
  assert.ok(shortGate.reasonVi?.includes("ngắn"));

  // 2. Clipping (> 5% samples >= 0.98)
  const clippedSpeech = makeSine(200, 0.5, 16000, 1.0);
  for (let i = 0; i < clippedSpeech.length; i++) {
    clippedSpeech[i] = clippedSpeech[i] >= 0 ? 0.995 : -0.995;
  }
  const clippedSig = concatFloat32([silence, clippedSpeech, silence]);
  const clipGate = analyzeVadAndSnr(clippedSig, 16000);
  assert.equal(clipGate.passed, false);
  assert.ok(clipGate.clippingRatio > 0.05);
  assert.ok(clipGate.reasonVi?.includes("vỡ tiếng"));

  // 3. Low SNR (< 12 dB): high noise floor vs weak speech
  const noisyBg = makeSine(100, 0.4, 16000, 0.1);
  const weakSpeech = makeSine(220, 0.5, 16000, 0.28); // ~8.9 dB
  const noisySig = concatFloat32([noisyBg, weakSpeech, noisyBg]);
  const snrGate = analyzeVadAndSnr(noisySig, 16000);
  assert.equal(snrGate.passed, false);
  assert.ok(snrGate.snrDb < 12);

  // 4. Clean speech passes (>0.25s, SNR >= 12 dB, clipping <= 5%)
  const cleanSpeech = makeSine(220, 0.6, 16000, 0.4);
  const cleanSig = concatFloat32([silence, cleanSpeech, silence]);
  const cleanGate = analyzeVadAndSnr(cleanSig, 16000);
  assert.equal(cleanGate.passed, true);
  assert.ok(cleanGate.snrDb >= 12);
  assert.ok(cleanGate.speechDurationSec >= 0.5);
});

test("YIN F0 estimator accurately tracks 220 Hz and 310 Hz periodic signals", () => {
  const frame220 = makeSine(220, 0.03, 16000, 0.45);
  const f0A = estimateYinPitchFrame(frame220, 16000);
  assert.ok(f0A !== null && Math.abs(f0A - 220) < 3, `Expected ~220 Hz, got ${f0A}`);

  const frame310 = makeSine(310, 0.03, 16000, 0.45);
  const f0B = estimateYinPitchFrame(frame310, 16000);
  assert.ok(f0B !== null && Math.abs(f0B - 310) < 4, `Expected ~310 Hz, got ${f0B}`);
});

test("medianFilter3 suppresses isolated octave jumps", () => {
  const raw = [200, 205, 410, 208, 210];
  const filtered = medianFilter3(raw);
  assert.deepEqual(filtered, [200, 205, 208, 210, 210]);
});

test("Chao 5-Level normalization and DDTW distinguish matching vs inverted tone contours", () => {
  const risingHz = [150, 165, 185, 210, 240, 275];
  const { chao } = normalizeToChao5Level(risingHz);
  assert.ok(chao[0] <= 1.5);
  assert.ok(chao[chao.length - 1] >= 4.5);

  const resampled = resampleCurve(chao, 6);
  const matchScore = computeDdtwScore(resampled, [1.2, 2.0, 2.8, 3.6, 4.3, 4.9]);
  const invertedScore = computeDdtwScore(resampled, [4.9, 4.3, 3.6, 2.8, 2.0, 1.2]);
  assert.ok(matchScore >= 85, `Expected high DDTW match score, got ${matchScore}`);
  assert.ok(invertedScore <= 45, `Expected low DDTW inverted score, got ${invertedScore}`);
});

test("FFT Spectral Centroid distinguishes 3200 Hz (retroflex) vs 6400 Hz (dental)", () => {
  const lowFric = makeSine(3200, 0.04, 16000, 0.4);
  const highFric = makeSine(6400, 0.04, 16000, 0.4);
  const cLow = computeSpectralCentroidHz(lowFric, 16000);
  const cHigh = computeSpectralCentroidHz(highFric, 16000);
  assert.ok(Math.abs(cLow - 3200) < 250, `Expected ~3200 Hz, got ${cLow}`);
  assert.ok(Math.abs(cHigh - 6400) < 250, `Expected ~6400 Hz, got ${cHigh}`);
});

test("extractAcousticFeatures raises aspiration_deficit and flat_tongue_error physical flags", () => {
  const quiet = makeSine(100, 0.2, 16000, 0.002);
  // Immediate voiced onset (VOT ~ 0 ms) on aspirated target 'p' -> aspiration_deficit
  const voicedImmediate = makeSine(220, 0.5, 16000, 0.45);
  const sigAsp = concatFloat32([quiet, voicedImmediate, quiet]);
  const resAsp = extractAcousticFeatures(
    sigAsp,
    [2.8, 3.2, 3.8, 4.4, 4.7, 3.1],
    "péng you",
    2,
    16000
  );
  assert.equal(resAsp.qualityGate.passed, true);
  assert.ok(resAsp.telemetry.vot_ms < 35);
  assert.ok(resAsp.telemetry.acoustic_flags.includes("aspiration_deficit"));

  // High-frequency fricative onset (6400 Hz) on retroflex target 'zh' -> flat_tongue_error
  const highFric = makeSine(6400, 0.08, 16000, 0.35);
  const sigRetro = concatFloat32([quiet, highFric, voicedImmediate, quiet]);
  const resRetro = extractAcousticFeatures(
    sigRetro,
    [4.9, 4.95, 5.0, 4.92, 4.88, 3.2],
    "zhī shi",
    2,
    16000
  );
  assert.ok(resRetro.telemetry.spectral_centroid_hz > 5200);
  assert.ok(resRetro.telemetry.acoustic_flags.includes("flat_tongue_error"));
});
