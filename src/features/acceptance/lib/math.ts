/** 无依赖统计 / 数值工具，供斜边 SFR 引擎与 Node 脚本共用。 */

/** 标准正态 CDF Φ(x)（Abramowitz–Stegun 7.1.26 的 CDF 形式，|误差| < 7.5e-8）。 */
export function normalCdf(x: number): number {
  const ax = Math.abs(x);
  const p = 0.2316419;
  const b1 = 0.319381530;
  const b2 = -0.356563782;
  const b3 = 1.781477937;
  const b4 = -1.821255978;
  const b5 = 1.330274429;
  const t = 1 / (1 + p * ax);
  const poly = (((((b5 * t + b4) * t + b3) * t + b2) * t + b1) * t);
  const pdf = Math.exp(-(ax * ax) / 2) / Math.sqrt(2 * Math.PI);
  const positive = 1 - pdf * poly;
  return x < 0 ? 1 - positive : positive;
}

/** 误差函数 erf(x)，由 erf(x)=2Φ(x√2)−1 导出（已对照 Python math.erf 验证）。 */
export function erf(x: number): number {
  return 2 * normalCdf(x * Math.SQRT2) - 1;
}

/** 高斯误差函数形式的阶跃 ESF：a + b·Φ((s-μ)/σ)，Φ 为标准正态 CDF。 */
export function erfStep(s: number, mu: number, sigma: number, a: number, b: number): number {
  return a + b * 0.5 * (1 + erf((s - mu) / (Math.SQRT2 * sigma)));
}

export function median(values: ArrayLike<number> | number[]): number {
  const arr = Array.from(values);
  if (arr.length === 0) return 0;
  arr.sort((x, y) => x - y);
  const mid = arr.length >> 1;
  return arr.length % 2 ? arr[mid] : 0.5 * (arr[mid - 1] + arr[mid]);
}

export function mean(values: ArrayLike<number> | number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return sum / values.length;
}

export function quantileSorted(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] * (hi - pos) + sorted[hi] * (pos - lo);
}

export function percentileCi(samples: number[], level = 0.95): [number, number] {
  const sorted = [...samples].sort((x, y) => x - y);
  const tail = (1 - level) / 2;
  return [quantileSorted(sorted, tail), quantileSorted(sorted, 1 - tail)];
}

/** 确定性 PRNG（mulberry32），保证数据集与 bootstrap 可复现。 */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 迭代基-2 FFT（原地）。re/im 长度必须为 2 的幂。 */
export function fftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = -2 * Math.PI / len;
    const wr = Math.cos(angle);
    const wi = Math.sin(angle);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < half; k++) {
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + half] * cr - im[i + k + half] * ci;
        const vi = re[i + k + half] * ci + im[i + k + half] * cr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + half] = ur - vr;
        im[i + k + half] = ui - vi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

/** 由实序列计算归一化幅度谱（单边，0..Nyquist）。f 轴单位由 dx 决定。 */
export function magnitudeSpectrum(signal: Float64Array, dx: number, padTo = 512): { f: number; m: number }[] {
  let n = 1;
  while (n < Math.max(signal.length, padTo)) n <<= 1;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < signal.length; i++) re[i] = signal[i];
  fftInPlace(re, im);
  const dc = Math.hypot(re[0], im[0]) || 1;
  const out: { f: number; m: number }[] = [];
  for (let k = 0; k <= n / 2; k++) {
    out.push({ f: k / (n * dx), m: Math.hypot(re[k], im[k]) / dc });
  }
  return out;
}

/** 在单调下降曲线上求 y=level 的 x（线性插值）；越界返回端点。 */
export function crossingX(points: { x: number; y: number }[], level: number): number {
  for (let i = 1; i < points.length; i++) {
    const p0 = points[i - 1];
    const p1 = points[i];
    if ((p0.y - level) * (p1.y - level) <= 0 && p1.y !== p0.y) {
      const t = (level - p0.y) / (p1.y - p0.y);
      return p0.x + t * (p1.x - p0.x);
    }
  }
  return points[points.length - 1]?.x ?? 0;
}

/** 高斯核一维平滑（边界截断）。 */
export function smoothGaussian(values: Float64Array, sigma: number, radius?: number): Float64Array {
  const r = radius ?? Math.max(1, Math.ceil(3 * sigma));
  const kernel: number[] = [];
  let sum = 0;
  for (let k = -r; k <= r; k++) {
    const w = Math.exp(-(k * k) / (2 * sigma * sigma));
    kernel.push(w);
    sum += w;
  }
  const out = new Float64Array(values.length);
  for (let i = 0; i < values.length; i++) {
    let acc = 0;
    let ws = 0;
    for (let k = -r; k <= r; k++) {
      const j = i + k;
      if (j < 0 || j >= values.length) continue;
      const w = kernel[k + r] / sum;
      acc += values[j] * w;
      ws += w;
    }
    out[i] = acc / ws;
  }
  return out;
}

/** 由 LSF 标准差 σ(px) 计算高斯等效 MTF50（cyc/px）：exp(-2π²σ²f²)=0.5 → f50=√ln2/(√2·π·σ)≈0.1874/σ。 */
export function mtf50FromSigma(sigmaPx: number): number {
  return Math.sqrt(Math.LN2) / (Math.SQRT2 * Math.PI * Math.max(sigmaPx, 1e-6));
}

export function sigmaFromMtf50(f50: number): number {
  return Math.sqrt(Math.LN2) / (Math.SQRT2 * Math.PI * Math.max(f50, 1e-6));
}

/** 高斯等效 MTF 曲线。 */
export function gaussianMtf(sigmaPx: number, maxF = 0.5, steps = 101): MtfCurvePoint[] {
  const out: MtfCurvePoint[] = [];
  for (let i = 0; i < steps; i++) {
    const f = maxF * i / (steps - 1);
    out.push({ f, m: Math.exp(-2 * Math.PI * Math.PI * sigmaPx * sigmaPx * f * f) });
  }
  return out;
}

export interface MtfCurvePoint { f: number; m: number }

/** 近似正态 95% 区间半宽 → SE。 */
export function seFromCi(ci: [number, number]): number {
  return (ci[1] - ci[0]) / (2 * 1.96);
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
