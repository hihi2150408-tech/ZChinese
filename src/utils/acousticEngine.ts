export type AcousticFlag = "aspiration_deficit" | "flat_tongue_error";

export interface VadSnrQualityGate {
  passed: boolean;
  reasonVi: string | null;
  speechDurationSec: number;
  totalDurationSec: number;
  snrDb: number;
  clippingRatio: number;
  noiseFloorRms: number;
  speechStartSample: number;
  speechEndSample: number;
}

export interface YinFrameResult {
  timeSec: number;
  f0Hz: number | null;
  voiced: boolean;
  rms: number;
}

export interface AcousticTelemetry {
  sampleRate: number;
  snr_db: number;
  duration_sec: number;
  clipping_pct: number;
  vot_ms: number;
  spectral_centroid_hz: number;
  speaking_rate_sps: number;
  pause_ratio: number;
  student_f0_chao_5level: number[];
  native_f0_chao_5level: number[];
  ddtw_tone_score: number;
  acoustic_flags: AcousticFlag[];
  voiced_frame_ratio: number;
  f0_min_hz: number;
  f0_max_hz: number;
}

export interface AcousticRecordingResult {
  wavBlob: Blob;
  wavBase64: string;
  wavUrl: string;
  samples16k: Float32Array;
  qualityGate: VadSnrQualityGate;
  telemetry: AcousticTelemetry;
}

const TARGET_SAMPLE_RATE = 16000;
const VAD_FRAME_MS = 20;
const YIN_WINDOW_MS = 30;
const YIN_HOP_MS = 10;
const YIN_THRESHOLD = 0.15;
const F0_MIN_HZ = 75;
const F0_MAX_HZ = 450;

const ASPIRATED_INITIALS = new Set(["p", "t", "k", "q", "ch", "c"]);
const RETROFLEX_INITIALS = new Set(["zh", "ch", "sh", "r"]);

/**
 * Downsample Float32 PCM audio to 16,000 Hz using linear interpolation.
 */
export function downsampleLinear(
  samples: Float32Array,
  sourceSampleRate: number,
  targetSampleRate = TARGET_SAMPLE_RATE
): Float32Array {
  if (samples.length === 0) return new Float32Array(0);
  if (sourceSampleRate === targetSampleRate) {
    return new Float32Array(samples);
  }

  const ratio = sourceSampleRate / targetSampleRate;
  const newLength = Math.max(1, Math.floor(samples.length / ratio));
  const result = new Float32Array(newLength);

  for (let i = 0; i < newLength; i++) {
    const srcPos = i * ratio;
    const idx0 = Math.floor(srcPos);
    const idx1 = Math.min(samples.length - 1, idx0 + 1);
    const frac = srcPos - idx0;
    result[i] = samples[idx0] * (1 - frac) + samples[idx1] * frac;
  }

  return result;
}

/**
 * Encode 16 kHz Mono Float32Array PCM samples into a standard 44-byte RIFF WAV (16-bit PCM).
 */
export function encodeWav16kMono(
  samples16k: Float32Array,
  sampleRate = TARGET_SAMPLE_RATE
): ArrayBuffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples16k.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  // RIFF chunk descriptor
  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");

  // fmt sub-chunk
  writeString(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);

  // data sub-chunk
  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples16k.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples16k[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return buffer;
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  if (typeof btoa === "function") {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString("base64");
}

/**
 * VAD & SNR Quality Gate on 20 ms frames (320 samples at 16 kHz).
 * Rejects if speech duration < 0.25s, SNR < 12 dB, or clipping > 5% (|x| >= 0.98).
 */
export function analyzeVadAndSnr(
  samples16k: Float32Array,
  sampleRate = TARGET_SAMPLE_RATE
): VadSnrQualityGate {
  const totalDurationSec = samples16k.length / sampleRate;
  const frameSize = Math.round((sampleRate * VAD_FRAME_MS) / 1000); // 320 samples
  const numFrames = Math.floor(samples16k.length / frameSize);

  if (numFrames < 3) {
    return {
      passed: false,
      reasonVi:
        "Bản thu âm quá ngắn (< 0.25 giây). Vui lòng giữ nút thu âm lâu hơn và đọc trọn vẹn từ/câu mục tiêu.",
      speechDurationSec: 0,
      totalDurationSec: Number(totalDurationSec.toFixed(2)),
      snrDb: 0,
      clippingRatio: 0,
      noiseFloorRms: 0,
      speechStartSample: 0,
      speechEndSample: samples16k.length,
    };
  }

  const frameRms: number[] = new Array(numFrames);
  const framePower: number[] = new Array(numFrames);

  for (let f = 0; f < numFrames; f++) {
    const start = f * frameSize;
    let sumSq = 0;
    for (let j = 0; j < frameSize; j++) {
      const v = samples16k[start + j];
      sumSq += v * v;
    }
    const power = sumSq / frameSize;
    framePower[f] = power;
    frameRms[f] = Math.sqrt(power);
  }

  // Dynamic noiseFloor: mean RMS of the lowest 20% energy frames
  const sortedRms = [...frameRms].sort((a, b) => a - b);
  const noiseCount = Math.max(1, Math.floor(numFrames * 0.2));
  let noiseRmsSum = 0;
  let noisePowerSum = 0;
  for (let i = 0; i < noiseCount; i++) {
    noiseRmsSum += sortedRms[i];
    noisePowerSum += sortedRms[i] * sortedRms[i];
  }
  const noiseFloorRms = noiseRmsSum / noiseCount;
  const meanPowerNoise = Math.max(noisePowerSum / noiseCount, 1e-9);

  // Voice Activity Detection threshold: energy > noiseFloor * 2.5 (with minimal absolute floor)
  const vadThreshold = Math.max(noiseFloorRms * 2.5, 0.008);
  const activeIndices: number[] = [];
  let speechPowerSum = 0;

  for (let f = 0; f < numFrames; f++) {
    if (frameRms[f] > vadThreshold) {
      activeIndices.push(f);
      speechPowerSum += framePower[f];
    }
  }

  if (activeIndices.length === 0) {
    return {
      passed: false,
      reasonVi:
        "Không phát hiện giọng nói rõ ràng trong bản thu (tín hiệu quá nhỏ hoặc im lặng). Hãy đưa micro lại gần và đọc to, rõ ràng hơn.",
      speechDurationSec: 0,
      totalDurationSec: Number(totalDurationSec.toFixed(2)),
      snrDb: 0,
      clippingRatio: 0,
      noiseFloorRms: Number(noiseFloorRms.toFixed(5)),
      speechStartSample: 0,
      speechEndSample: 0,
    };
  }

  const firstFrame = activeIndices[0];
  const lastFrame = activeIndices[activeIndices.length - 1];
  const speechStartSample = firstFrame * frameSize;
  const speechEndSample = Math.min(samples16k.length, (lastFrame + 1) * frameSize);

  const speechDurationSec = (speechEndSample - speechStartSample) / sampleRate;
  const meanPowerSpeech = speechPowerSum / activeIndices.length;
  const snrDb = 10 * Math.log10(Math.max(meanPowerSpeech, 1e-9) / meanPowerNoise);

  // Clipping check across active speech region (|x| >= 0.98)
  let clippedCount = 0;
  const activeSampleCount = Math.max(1, speechEndSample - speechStartSample);
  for (let i = speechStartSample; i < speechEndSample; i++) {
    if (Math.abs(samples16k[i]) >= 0.98) {
      clippedCount++;
    }
  }
  const clippingRatio = clippedCount / activeSampleCount;

  // Enforce strict quality gate rules
  if (speechDurationSec < 0.25) {
    return {
      passed: false,
      reasonVi: `Đoạn giọng nói thực tế quá ngắn (${speechDurationSec.toFixed(2)}s < 0.25s). Vui lòng đọc chậm rãi, đủ âm tiết và thu lại.`,
      speechDurationSec: Number(speechDurationSec.toFixed(2)),
      totalDurationSec: Number(totalDurationSec.toFixed(2)),
      snrDb: Number(snrDb.toFixed(1)),
      clippingRatio: Number(clippingRatio.toFixed(4)),
      noiseFloorRms: Number(noiseFloorRms.toFixed(5)),
      speechStartSample,
      speechEndSample,
    };
  }

  if (clippingRatio > 0.05) {
    return {
      passed: false,
      reasonVi: `Âm thanh bị vỡ tiếng / rè micro (${(clippingRatio * 100).toFixed(1)}% mẫu vượt ngưỡng đỉnh > 5%). Hãy đặt micro xa miệng hơn 10–15 cm rồi thu lại.`,
      speechDurationSec: Number(speechDurationSec.toFixed(2)),
      totalDurationSec: Number(totalDurationSec.toFixed(2)),
      snrDb: Number(snrDb.toFixed(1)),
      clippingRatio: Number(clippingRatio.toFixed(4)),
      noiseFloorRms: Number(noiseFloorRms.toFixed(5)),
      speechStartSample,
      speechEndSample,
    };
  }

  if (snrDb < 12) {
    return {
      passed: false,
      reasonVi: `Môi trường quá ồn — tỷ số tín hiệu/nhiễu chỉ đạt ${snrDb.toFixed(1)} dB (yêu cầu ≥ 12 dB). Vui lòng di chuyển sang nơi yên tĩnh hơn và đọc rõ gần micro.`,
      speechDurationSec: Number(speechDurationSec.toFixed(2)),
      totalDurationSec: Number(totalDurationSec.toFixed(2)),
      snrDb: Number(snrDb.toFixed(1)),
      clippingRatio: Number(clippingRatio.toFixed(4)),
      noiseFloorRms: Number(noiseFloorRms.toFixed(5)),
      speechStartSample,
      speechEndSample,
    };
  }

  return {
    passed: true,
    reasonVi: null,
    speechDurationSec: Number(speechDurationSec.toFixed(2)),
    totalDurationSec: Number(totalDurationSec.toFixed(2)),
    snrDb: Number(snrDb.toFixed(1)),
    clippingRatio: Number(clippingRatio.toFixed(4)),
    noiseFloorRms: Number(noiseFloorRms.toFixed(5)),
    speechStartSample,
    speechEndSample,
  };
}

/**
 * Full YIN F0 pitch estimator on a single frame:
 * - Difference function d(tau)
 * - Cumulative Mean Normalized Difference Function (CMNDF)
 * - Absolute threshold = 0.15
 * - Parabolic interpolation
 * - Human vocal range 75 Hz – 450 Hz
 */
export function estimateYinPitchFrame(
  frame: Float32Array,
  sampleRate = TARGET_SAMPLE_RATE,
  threshold = YIN_THRESHOLD
): number | null {
  const tauMin = Math.max(2, Math.floor(sampleRate / F0_MAX_HZ)); // ~35 at 16 kHz
  const tauMax = Math.min(
    Math.floor(frame.length / 2),
    Math.ceil(sampleRate / F0_MIN_HZ)
  ); // ~214 at 16 kHz

  if (tauMax <= tauMin) return null;

  const integrationLen = frame.length - tauMax;
  if (integrationLen < 32) return null;

  const d = new Float64Array(tauMax + 1);
  const cmndf = new Float64Array(tauMax + 1);
  cmndf[0] = 1;

  let runningSum = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    let sum = 0;
    for (let j = 0; j < integrationLen; j++) {
      const diff = frame[j] - frame[j + tau];
      sum += diff * diff;
    }
    d[tau] = sum;
    runningSum += sum;
    cmndf[tau] = runningSum > 0 ? (d[tau] * tau) / runningSum : 1;
  }

  // Absolute threshold search: first local minimum under threshold
  let tauEstimate = -1;
  for (let tau = tauMin; tau <= tauMax; tau++) {
    if (cmndf[tau] < threshold) {
      while (tau + 1 <= tauMax && cmndf[tau + 1] < cmndf[tau]) {
        tau++;
      }
      tauEstimate = tau;
      break;
    }
  }

  if (tauEstimate === -1) return null;

  // Parabolic interpolation around tauEstimate
  let betterTau = tauEstimate;
  if (tauEstimate > tauMin && tauEstimate < tauMax) {
    const s0 = cmndf[tauEstimate - 1];
    const s1 = cmndf[tauEstimate];
    const s2 = cmndf[tauEstimate + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-12) {
      const delta = (s2 - s0) / denom;
      if (Math.abs(delta) < 1) {
        betterTau = tauEstimate + delta;
      }
    }
  }

  const f0 = sampleRate / betterTau;
  if (f0 < F0_MIN_HZ || f0 > F0_MAX_HZ || !Number.isFinite(f0)) {
    return null;
  }
  return f0;
}

/**
 * Extract YIN F0 track over speech signal using 30 ms sliding window and 10 ms hop.
 */
export function extractYinF0Track(
  speechSamples: Float32Array,
  sampleRate = TARGET_SAMPLE_RATE,
  noiseFloorRms = 0.005
): YinFrameResult[] {
  const windowSize = Math.round((sampleRate * YIN_WINDOW_MS) / 1000); // 480 samples
  const hopSize = Math.round((sampleRate * YIN_HOP_MS) / 1000); // 160 samples
  const results: YinFrameResult[] = [];

  if (speechSamples.length < windowSize) {
    return results;
  }

  const minVoicedRms = Math.max(noiseFloorRms * 1.5, 0.006);

  for (let start = 0; start + windowSize <= speechSamples.length; start += hopSize) {
    const frame = speechSamples.subarray(start, start + windowSize);
    let sumSq = 0;
    for (let i = 0; i < windowSize; i++) {
      sumSq += frame[i] * frame[i];
    }
    const rms = Math.sqrt(sumSq / windowSize);
    const f0 = rms >= minVoicedRms ? estimateYinPitchFrame(frame, sampleRate) : null;
    results.push({
      timeSec: start / sampleRate,
      f0Hz: f0,
      voiced: f0 !== null,
      rms,
    });
  }

  return results;
}

/**
 * 3-point median filter to remove octave jumps from F0 sequences.
 */
export function medianFilter3(values: number[]): number[] {
  if (values.length <= 2) return [...values];
  const out = new Array<number>(values.length);
  out[0] = values[0];
  out[values.length - 1] = values[values.length - 1];

  for (let i = 1; i < values.length - 1; i++) {
    const a = values[i - 1];
    const b = values[i];
    const c = values[i + 1];
    out[i] = a + b + c - Math.min(a, b, c) - Math.max(a, b, c);
  }
  return out;
}

function percentile(sortedAsc: number[], p: number): number {
  if (sortedAsc.length === 0) return 0;
  if (sortedAsc.length === 1) return sortedAsc[0];
  const idx = p * (sortedAsc.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const frac = idx - lo;
  return sortedAsc[lo] * (1 - frac) + sortedAsc[hi] * frac;
}

/**
 * Gender-independent Chao 5-Level T-value normalization:
 * T(t) = 1 + 4 * (log10(F0(t)) - log10(F0_min)) / (log10(F0_max) - log10(F0_min))
 * where F0_min = 5th percentile, F0_max = 95th percentile.
 */
export function normalizeToChao5Level(f0Values: number[]): {
  chao: number[];
  f0MinHz: number;
  f0MaxHz: number;
} {
  const valid = f0Values.filter((v) => Number.isFinite(v) && v > 0);
  if (valid.length === 0) {
    return { chao: [], f0MinHz: 0, f0MaxHz: 0 };
  }

  const sorted = [...valid].sort((a, b) => a - b);
  const f0MinHz = percentile(sorted, 0.05);
  const f0MaxHz = percentile(sorted, 0.95);

  const logMin = Math.log10(Math.max(f0MinHz, 1));
  const logMax = Math.log10(Math.max(f0MaxHz, 1));
  const logSpan = logMax - logMin;

  // Handle nearly constant pitch (e.g., pure Tone 1) gracefully without NaN
  if (logSpan < 0.015) {
    const medianHz = percentile(sorted, 0.5);
    const flatLevel = medianHz >= 210 ? 4.6 : medianHz >= 160 ? 3.8 : 3.2;
    return {
      chao: valid.map(() => Number(flatLevel.toFixed(2))),
      f0MinHz: Number(f0MinHz.toFixed(1)),
      f0MaxHz: Number(f0MaxHz.toFixed(1)),
    };
  }

  const chao = valid.map((f0) => {
    const t = 1 + (4 * (Math.log10(f0) - logMin)) / logSpan;
    return Number(Math.max(1.0, Math.min(5.0, t)).toFixed(2));
  });

  return {
    chao,
    f0MinHz: Number(f0MinHz.toFixed(1)),
    f0MaxHz: Number(f0MaxHz.toFixed(1)),
  };
}

/**
 * Resample a numeric curve to an exact target length via linear interpolation.
 */
export function resampleCurve(curve: number[], targetLength: number): number[] {
  if (targetLength <= 0) return [];
  if (curve.length === 0) return new Array(targetLength).fill(3.0);
  if (curve.length === 1) return new Array(targetLength).fill(Number(curve[0].toFixed(2)));
  if (curve.length === targetLength) return curve.map((v) => Number(v.toFixed(2)));

  const out: number[] = new Array(targetLength);
  for (let i = 0; i < targetLength; i++) {
    const pos = (i / Math.max(1, targetLength - 1)) * (curve.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(curve.length - 1, lo + 1);
    const frac = pos - lo;
    out[i] = Number((curve[lo] * (1 - frac) + curve[hi] * frac).toFixed(2));
  }
  return out;
}

/**
 * Compute Derivative Dynamic Time Warping (DDTW) contour similarity score (0–100).
 */
export function computeDdtwScore(
  studentCurve: number[],
  nativeCurve: number[]
): number {
  const n = studentCurve.length;
  const m = nativeCurve.length;
  if (n < 2 || m < 2) return 0;

  const estimateDerivatives = (seq: number[]): number[] => {
    const d = new Array<number>(seq.length);
    for (let i = 0; i < seq.length; i++) {
      if (i === 0) {
        d[i] = seq[1] - seq[0];
      } else if (i === seq.length - 1) {
        d[i] = seq[seq.length - 1] - seq[seq.length - 2];
      } else {
        // Keogh & Pazzani DDTW derivative estimate
        d[i] = (seq[i] - seq[i - 1] + (seq[i + 1] - seq[i - 1]) / 2) / 2;
      }
    }
    return d;
  };

  const dS = estimateDerivatives(studentCurve);
  const dN = estimateDerivatives(nativeCurve);

  // DTW DP table over derivatives
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(Infinity)
  );
  dp[0][0] = 0;

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const cost = Math.abs(dS[i - 1] - dN[j - 1]);
      dp[i][j] = cost + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }

  const avgDerivDist = dp[n][m] / (n + m);

  // Also measure mean absolute level difference (resampled to same length)
  const resampledS = resampleCurve(studentCurve, m);
  let levelDistSum = 0;
  for (let i = 0; i < m; i++) {
    levelDistSum += Math.abs(resampledS[i] - nativeCurve[i]);
  }
  const avgLevelDist = levelDistSum / m;

  // Combine shape (70% DDTW derivative) + absolute register (30% Chao level)
  const combinedDist = avgDerivDist * 0.7 + avgLevelDist * 0.3;
  // Calibrated mapping: 0 -> 100, 0.5 -> ~77, 1.0 -> ~55, 2.0 -> ~10
  const score = Math.round(Math.max(0, Math.min(100, 100 - combinedDist * 46)));
  return score;
}

/**
 * In-place Radix-2 Cooley-Tukey FFT on real/imag arrays of power-of-2 length.
 */
function fftRadix2(real: Float64Array, imag: Float64Array): void {
  const n = real.length;
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const angleStep = (-2 * Math.PI) / size;
    for (let i = 0; i < n; i += size) {
      for (let k = 0; k < half; k++) {
        const angle = k * angleStep;
        const wr = Math.cos(angle);
        const wi = Math.sin(angle);
        const evenIdx = i + k;
        const oddIdx = i + k + half;
        const tr = wr * real[oddIdx] - wi * imag[oddIdx];
        const ti = wr * imag[oddIdx] + wi * real[oddIdx];
        real[oddIdx] = real[evenIdx] - tr;
        imag[oddIdx] = imag[evenIdx] - ti;
        real[evenIdx] += tr;
        imag[evenIdx] += ti;
      }
    }
  }
}

/**
 * Compute Spectral Centroid (Hz) of a consonant/fricative segment via Hann-windowed FFT.
 */
export function computeSpectralCentroidHz(
  samples: Float32Array,
  sampleRate = TARGET_SAMPLE_RATE
): number {
  if (samples.length < 32) return 0;
  let fftSize = 512;
  while (fftSize > samples.length && fftSize > 64) {
    fftSize >>= 1;
  }

  const real = new Float64Array(fftSize);
  const imag = new Float64Array(fftSize);

  for (let i = 0; i < fftSize; i++) {
    const hann = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
    real[i] = (i < samples.length ? samples[i] : 0) * hann;
  }

  fftRadix2(real, imag);

  let weightedFreqSum = 0;
  let magSum = 0;
  const half = fftSize >> 1;
  const binHz = sampleRate / fftSize;

  for (let k = 1; k < half; k++) {
    const mag = Math.hypot(real[k], imag[k]);
    weightedFreqSum += k * binHz * mag;
    magSum += mag;
  }

  if (magSum <= 1e-12) return 0;
  return Math.round(weightedFreqSum / magSum);
}

/**
 * Extract initial consonants from a Pinyin string to evaluate physical acoustic targets.
 */
function extractTargetInitials(pinyin: string): string[] {
  const clean = pinyin
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/[^a-zāáǎàōóǒòēéěèīíǐìūúǔùǖǘǚǜü\s]/g, " ")
    .trim();
  if (!clean) return [];
  const tokens = clean.split(/\s+/).filter(Boolean);
  const initials: string[] = [];

  for (const tok of tokens) {
    if (tok.startsWith("zh")) initials.push("zh");
    else if (tok.startsWith("ch")) initials.push("ch");
    else if (tok.startsWith("sh")) initials.push("sh");
    else if (/^[bpmfdtnlgkhjqxrzcs]/.test(tok)) initials.push(tok[0]);
  }
  return initials;
}

/**
 * Measure physical DSP features (VOT, Spectral Centroid, F0 Chao 5-Level, DDTW, Speaking Rate, Pause Ratio)
 * and generate L1-L2 Vietnamese-Chinese interference flags.
 */
export function extractAcousticFeatures(
  samples16k: Float32Array,
  nativeF0: number[],
  targetPinyin: string,
  syllableCount: number,
  sampleRate = TARGET_SAMPLE_RATE
): { qualityGate: VadSnrQualityGate; telemetry: AcousticTelemetry } {
  const qualityGate = analyzeVadAndSnr(samples16k, sampleRate);
  const trimmed = samples16k.subarray(
    qualityGate.speechStartSample,
    Math.max(qualityGate.speechStartSample, qualityGate.speechEndSample)
  );

  const yinFrames = extractYinF0Track(trimmed, sampleRate, qualityGate.noiseFloorRms);
  const rawVoicedF0 = yinFrames
    .filter((f) => f.voiced && f.f0Hz !== null)
    .map((f) => f.f0Hz as number);

  // Median filter (3-pt) to remove octave jumps
  const filteredF0 = medianFilter3(rawVoicedF0);
  const { chao, f0MinHz, f0MaxHz } = normalizeToChao5Level(filteredF0);
  const targetLen = Math.max(4, nativeF0.length || 6);
  const studentF0Chao =
    chao.length >= 2 ? resampleCurve(chao, targetLen) : new Array(targetLen).fill(3.0);
  const ddtwScore = chao.length >= 2 ? computeDdtwScore(studentF0Chao, nativeF0) : 0;

  // VOT (Voice Onset Time — ms):
  // Burst onset (first frame with energy jump > noiseFloor * 2.5) to first voiced frame (YIN)
  const burstThreshold = Math.max(qualityGate.noiseFloorRms * 2.5, 0.01);
  let burstFrameIdx = yinFrames.findIndex((f) => f.rms >= burstThreshold);
  if (burstFrameIdx < 0) burstFrameIdx = 0;

  let firstVoicedIdx = -1;
  for (let i = burstFrameIdx; i < yinFrames.length; i++) {
    const isStableVoiced =
      yinFrames[i].voiced &&
      (i + 1 >= yinFrames.length || yinFrames[i + 1].voiced);
    if (isStableVoiced) {
      firstVoicedIdx = i;
      break;
    }
  }
  if (firstVoicedIdx === -1) {
    firstVoicedIdx = yinFrames.findIndex((f) => f.voiced);
  }
  const votMs =
    firstVoicedIdx >= burstFrameIdx
      ? Math.round((firstVoicedIdx - burstFrameIdx) * YIN_HOP_MS)
      : 0;

  // Spectral Centroid (Hz) over the initial fricative/consonant segment
  const consonantEndSample = Math.min(
    trimmed.length,
    Math.max(
      Math.round(sampleRate * 0.06), // at least 60ms
      firstVoicedIdx > burstFrameIdx
        ? Math.round((firstVoicedIdx * YIN_HOP_MS * sampleRate) / 1000)
        : Math.round(sampleRate * 0.08)
    )
  );
  const consonantStartSample = Math.min(
    consonantEndSample,
    Math.round((burstFrameIdx * YIN_HOP_MS * sampleRate) / 1000)
  );
  const consonantSlice = trimmed.subarray(
    consonantStartSample,
    Math.max(consonantStartSample + 256, consonantEndSample)
  );
  const spectralCentroidHz = computeSpectralCentroidHz(
    consonantSlice.length >= 64 ? consonantSlice : trimmed.subarray(0, Math.min(512, trimmed.length)),
    sampleRate
  );

  // Speaking Rate & Pause Ratio
  const safeDuration = Math.max(0.1, qualityGate.speechDurationSec);
  const safeSyllables = Math.max(1, syllableCount);
  const speakingRateSps = Number((safeSyllables / safeDuration).toFixed(2));

  const pauseThreshold = Math.max(qualityGate.noiseFloorRms * 2.0, 0.008);
  const silentFrames = yinFrames.filter((f) => f.rms < pauseThreshold).length;
  const pauseRatio =
    yinFrames.length > 0 ? Number((silentFrames / yinFrames.length).toFixed(2)) : 0;

  const voicedFrameRatio =
    yinFrames.length > 0
      ? Number((rawVoicedF0.length / yinFrames.length).toFixed(2))
      : 0;

  // Acoustic Interference Flags (Group 1 & Group 2)
  const targetInitials = extractTargetInitials(targetPinyin);
  const acousticFlags: AcousticFlag[] = [];

  const hasAspiratedTarget = targetInitials.some((init) => ASPIRATED_INITIALS.has(init));
  if (hasAspiratedTarget && votMs < 35) {
    acousticFlags.push("aspiration_deficit");
  }

  const hasRetroflexTarget = targetInitials.some((init) => RETROFLEX_INITIALS.has(init));
  if (hasRetroflexTarget && spectralCentroidHz > 5200) {
    acousticFlags.push("flat_tongue_error");
  }

  const telemetry: AcousticTelemetry = {
    sampleRate,
    snr_db: qualityGate.snrDb,
    duration_sec: qualityGate.speechDurationSec,
    clipping_pct: Number((qualityGate.clippingRatio * 100).toFixed(1)),
    vot_ms: votMs,
    spectral_centroid_hz: spectralCentroidHz,
    speaking_rate_sps: speakingRateSps,
    pause_ratio: pauseRatio,
    student_f0_chao_5level: studentF0Chao,
    native_f0_chao_5level: nativeF0.map((v) => Number(v.toFixed(2))),
    ddtw_tone_score: ddtwScore,
    acoustic_flags: acousticFlags,
    voiced_frame_ratio: voicedFrameRatio,
    f0_min_hz: f0MinHz,
    f0_max_hz: f0MaxHz,
  };

  return { qualityGate, telemetry };
}

/**
 * Browser-side Web Audio API 16 kHz Mono PCM Recorder + Real-Time RMS Streamer.
 */
export class AcousticEngine {
  private audioCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private silentGainNode: GainNode | null = null;
  private pcmChunks: Float32Array[] = [];
  private sourceSampleRate = 48000;
  private isActive = false;

  public async startRecording(
    onAudioFrame?: (rms: number, samples: Float32Array) => void
  ): Promise<void> {
    this.cleanup();

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      throw new Error("Trình duyệt không hỗ trợ thu âm Micro (Web Audio API).");
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false,
        channelCount: 1,
      },
    });

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;

    const audioCtx = new AudioCtx();
    if (audioCtx.state === "suspended") {
      await audioCtx.resume();
    }

    const source = audioCtx.createMediaStreamSource(stream);
    // ScriptProcessorNode provides synchronous Float32 PCM chunks without external worklet file dependencies
    const processor = audioCtx.createScriptProcessor(2048, 1, 1);
    const silentGain = audioCtx.createGain();
    silentGain.gain.value = 0;

    this.stream = stream;
    this.audioCtx = audioCtx;
    this.sourceNode = source;
    this.processorNode = processor;
    this.silentGainNode = silentGain;
    this.sourceSampleRate = audioCtx.sampleRate;
    this.pcmChunks = [];
    this.isActive = true;

    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      if (!this.isActive) return;
      const input = event.inputBuffer.getChannelData(0);
      const copy = new Float32Array(input.length);
      copy.set(input);
      this.pcmChunks.push(copy);

      if (onAudioFrame) {
        let sumSq = 0;
        for (let i = 0; i < copy.length; i++) {
          sumSq += copy[i] * copy[i];
        }
        const rms = Math.sqrt(sumSq / copy.length);
        onAudioFrame(rms, copy);
      }
    };

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(audioCtx.destination);
  }

  public stopAndAnalyze(
    nativeF0: number[],
    targetPinyin: string,
    syllableCount: number
  ): AcousticRecordingResult {
    this.isActive = false;

    const totalLen = this.pcmChunks.reduce((acc, c) => acc + c.length, 0);
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const chunk of this.pcmChunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    const sampleRateBefore = this.sourceSampleRate;
    this.cleanup();

    const samples16k = downsampleLinear(merged, sampleRateBefore, TARGET_SAMPLE_RATE);
    const { qualityGate, telemetry } = extractAcousticFeatures(
      samples16k,
      nativeF0,
      targetPinyin,
      syllableCount,
      TARGET_SAMPLE_RATE
    );

    const wavBuffer = encodeWav16kMono(samples16k, TARGET_SAMPLE_RATE);
    const wavBlob = new Blob([wavBuffer], { type: "audio/wav" });
    const wavBase64 = arrayBufferToBase64(wavBuffer);
    const wavUrl =
      typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
        ? URL.createObjectURL(wavBlob)
        : "";

    return {
      wavBlob,
      wavBase64,
      wavUrl,
      samples16k,
      qualityGate,
      telemetry,
    };
  }

  public cancel(): void {
    this.isActive = false;
    this.pcmChunks = [];
    this.cleanup();
  }

  private cleanup(): void {
    if (this.processorNode) {
      this.processorNode.onaudioprocess = null;
      try {
        this.processorNode.disconnect();
      } catch {
        // ignore
      }
      this.processorNode = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }
    if (this.silentGainNode) {
      try {
        this.silentGainNode.disconnect();
      } catch {
        // ignore
      }
      this.silentGainNode = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
  }
}
