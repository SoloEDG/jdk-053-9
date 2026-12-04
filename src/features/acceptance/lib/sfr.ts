import type {
  Axis, Band, EdgeGroup, EdgeMeasurement, EsfPoint, MtfPoint, PhaseBin, TargetPhoto,
} from '../model/types';
import {
  clamp, crossingX, gaussianMtf, magnitudeSpectrum, median, mtf50FromSigma,
  normalCdf, percentileCi, rng, smoothGaussian,
} from './math';

export interface SegmentFrame {
  length: number;
  /** 沿边单位向量。 */
  t: { x: number; y: number };
  /** 剖面法线单位向量（t 旋转 -90°）。 */
  n: { x: number; y: number };
}

export function segmentFrame(a: { x: number; y: number }, b: { x: number; y: number }): SegmentFrame {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-6) throw Error('边段两端重合。');
  const t = { x: dx / length, y: dy / length };
  return { length, t, n: { x: t.y, y: -t.x } };
}

export interface MeasureOptions {
  /** 剖面半宽（px）。 */
  radius?: number;
  /** ESF 采样步长（px）。 */
  ds?: number;
  /** bootstrap 重采样次数（沿扫描线）。 */
  bootstraps?: number;
  seed?: number;
  /** 实长尺度 µm/px。 */
  umPerPixel?: number | null;
}

export interface EsfSummary {
  /** 主 σ（px）：支撑窗鲁棒矩估计，与 bootstrap 同源。 */
  sigmaPx: number;
  /** erf 最小二乘拟合 σ（交叉验证，通常与矩估计差 <0.05px）。 */
  fitSigmaPx: number;
  momentSigmaPx: number;
  mu: number;
  mtfEmp: MtfPoint[];
  mtf50Emp: number;
  noiseFloor: number;
  fitResidual: number;
  contrast: number;
  lsf: Float64Array;
}

/** 加权矩：在 |s-center|<=half 的支撑内用非负 LSF 权重估计 σ。 */
function supportedMoment(grid: number[], lsf: Float64Array, center: number, half: number): { sigma: number; mu: number } {
  let wSum = 0;
  let mu = 0;
  for (let j = 0; j < grid.length; j++) {
    if (Math.abs(grid[j] - center) > half) continue;
    const w = Math.max(lsf[j], 0);
    wSum += w;
    mu += w * grid[j];
  }
  mu = wSum > 0 ? mu / wSum : center;
  let variance = 0;
  for (let j = 0; j < grid.length; j++) {
    if (Math.abs(grid[j] - mu) > half) continue;
    const w = Math.max(lsf[j], 0);
    variance += w * (grid[j] - mu) * (grid[j] - mu);
  }
  return { sigma: clamp(Math.sqrt(variance / Math.max(wSum, 1e-9)), 0.35, 4), mu };
}

/** 由 ESF 网格计算 LSF（轻度平滑后中心差分）。 */
function derivativeLsf(grid: number[], esf: Float64Array, smoothBins = 1.5): Float64Array {
  const ds = grid[1] - grid[0];
  const n = grid.length;
  const smoothed = smoothGaussian(esf, smoothBins);
  const lsf = new Float64Array(n);
  for (let j = 1; j < n - 1; j++) lsf[j] = (smoothed[j + 1] - smoothed[j - 1]) / (2 * ds);
  lsf[0] = lsf[1];
  lsf[n - 1] = lsf[n - 2];
  return lsf;
}

/** 鲁棒矩 σ：两趟支撑窗，避免远端噪声导数权重膨胀二阶矩。 */
export function robustSigmaFromEsf(grid: number[], esf: Float64Array): number {
  const lsf = derivativeLsf(grid, esf);
  const init = supportedMoment(grid, lsf, 0, 4);
  const half = clamp(4 * init.sigma, 2.5, 6);
  const fin = supportedMoment(grid, lsf, init.mu, half);
  return fin.sigma;
}

/** erf 阶跃最小二乘拟合（α + β·Φ((s-μ)/σ)），粗搜+精修，返回稳健 σ 与 RMSE。 */
function fitErfEsf(grid: number[], esf: Float64Array): { sigma: number; mu: number; rmse: number } {
  const fitAt = (sig: number, mu: number) => {
    let s00 = 0, s01 = 0, s11 = 0, y0 = 0, y1 = 0;
    const phi = new Float64Array(grid.length);
    for (let j = 0; j < grid.length; j++) {
      const p = normalCdf((grid[j] - mu) / sig);
      phi[j] = p;
      const y = esf[j];
      s00 += 1; s01 += p; s11 += p * p; y0 += y; y1 += p * y;
    }
    const det = s00 * s11 - s01 * s01 || 1;
    const alpha = (y0 * s11 - s01 * y1) / det;
    const beta = (s00 * y1 - s01 * y0) / det;
    let ss = 0;
    for (let j = 0; j < grid.length; j++) {
      const pred = alpha + beta * phi[j];
      ss += (esf[j] - pred) ** 2;
    }
    return { rmse: Math.sqrt(ss / grid.length), alpha, beta };
  };
  let best = { sigma: 1.0, mu: 0, rmse: Infinity };
  for (let sig = 0.55; sig <= 2.6001; sig += 0.02) {
    for (let mu = -0.3; mu <= 0.3001; mu += 0.1) {
      const r = fitAt(sig, mu).rmse;
      if (r < best.rmse) best = { sigma: sig, mu, rmse: r };
    }
  }
  const cSig = best.sigma, cMu = best.mu;
  for (let sig = cSig - 0.02; sig <= cSig + 0.0201; sig += 0.005) {
    for (let mu = cMu - 0.1; mu <= cMu + 0.1001; mu += 0.025) {
      const r = fitAt(sig, mu).rmse;
      if (r < best.rmse) best = { sigma: sig, mu, rmse: r };
    }
  }
  return { sigma: best.sigma, mu: best.mu, rmse: best.rmse };
}

/** 经验 MTF：对轻度平滑后的 LSF 直接 FFT（不另加窗——LSF 已局部化，
 *  额外 Hann 窗会压制真实尾部使 MTF50 偏高；尾部噪声由 ESF 中位数平滑与高频底噪估计约束）。 */
function empiricalMtf(grid: number[], lsf: Float64Array): MtfPoint[] {
  const ds = grid[1] - grid[0];
  return magnitudeSpectrum(lsf, ds, 512)
    .filter(p => p.f <= 0.5 + 1e-9)
    .map(p => ({ f: p.f, m: clamp(p.m, 0, 1.05) }));
}

/** 由定向后的 ESF 细网格计算稳健 σ、经验 MTF 与拟合残差。 */
function summarizeEsfGrid(grid: number[], esfOriented: Float64Array, robustOnly = false): EsfSummary {
  const n = grid.length;
  const lsf = derivativeLsf(grid, esfOriented, 1.2);
  const momentSigma = robustSigmaFromEsf(grid, esfOriented);
  const fit = robustOnly ? { sigma: momentSigma, mu: 0, rmse: 0 } : fitErfEsf(grid, esfOriented);
  // 主估计取与 bootstrap 同源的支撑窗鲁棒矩；erf 拟合作为交叉验证与残差指标。
  const sigmaPx = momentSigma;
  const mu = fit.mu;
  const mtfEmp = empiricalMtf(grid, lsf);
  const mtf50Emp = crossingX(mtfEmp.map(p => ({ x: p.f, y: p.m })), 0.5);
  const hf = mtfEmp.filter(p => p.f >= 0.4 && p.f <= 0.5);
  const noiseFloor = hf.length ? median(hf.map(p => p.m)) : 0;
  const contrast = Math.max(0, (() => {
    const head = Array.from(esfOriented.slice(0, 5));
    const tail = Array.from(esfOriented.slice(n - 5));
    return median(tail) - median(head);
  })());
  return {
    sigmaPx, momentSigmaPx: momentSigma, fitSigmaPx: fit.sigma, mu,
    mtfEmp, mtf50Emp, noiseFloor, fitResidual: fit.rmse, contrast, lsf,
  };
}

/** 由 EsfPoint 序列做完整分析（含 erf 拟合，主估计路径）。 */
export function analyzeEsfPoints(esf: EsfPoint[]): EsfSummary {
  const grid = esf.map(p => p.s);
  const values = Float64Array.from(esf.map(p => p.v));
  return summarizeEsfGrid(grid, values, false);
}

/** 快速分析（鲁棒矩 + 窗化 MTF，不做 erf 网格搜索），供 bootstrap 大批量调用。 */
export function analyzeEsfFast(esf: EsfPoint[]): EsfSummary {
  const grid = esf.map(p => p.s);
  const values = Float64Array.from(esf.map(p => p.v));
  return summarizeEsfGrid(grid, values, true);
}

/** 仅由 ESF 点序列快速估计鲁棒 σ（bootstrap 用）。 */
export function sigmaOfEsfPoints(esf: EsfPoint[]): number {
  return robustSigmaFromEsf(esf.map(p => p.s), Float64Array.from(esf.map(p => p.v)));
}

function phaseHistogram(phases: number[], bins = 10): PhaseBin[] {
  const counts = new Array<number>(bins).fill(0);
  for (const p of phases) {
    const idx = Math.min(bins - 1, Math.floor(p * bins));
    counts[idx]++;
  }
  return counts.map((count, i) => ({ phase: (i + 0.5) / bins, count }));
}

function mod1(v: number): number {
  return ((v % 1) + 1) % 1;
}

/** 测量单个边组（一张照片上的一条边）。 */
export function measureGroup(group: EdgeGroup, photo: TargetPhoto, options: MeasureOptions = {}): EdgeMeasurement {
  const radius = options.radius ?? 10;
  const ds = options.ds ?? 0.1;
  const bootstraps = options.bootstraps ?? 60;
  const seed = options.seed ?? 1;
  const umPerPixel = options.umPerPixel ?? null;

  const frame = segmentFrame(group.a, group.b);
  const { length, t, n } = frame;
  const S = Math.round((2 * radius) / ds);
  const grid: number[] = new Array(S + 1);
  for (let j = 0; j <= S; j++) grid[j] = -radius + j * ds;

  const rows = Math.max(12, Math.round(length));
  const stride = S + 1;
  const profile = new Float64Array(rows * stride);
  const phases: number[] = new Array(rows);

  for (let k = 0; k < rows; k++) {
    const u = ((k + 0.5) / rows) * length;
    const bx = group.a.x + t.x * u;
    const by = group.a.y + t.y * u;
    const rowBase = k * stride;
    for (let j = 0; j <= S; j++) {
      const s = grid[j];
      profile[rowBase + j] = sampleBilinear(photo.gray, photo.width, photo.height, bx + n.x * s, by + n.y * s);
    }
    // 逐扫描线亚像素边心（中点 crossing 线性插值），用于像素相位证据。
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = 0; j <= S; j++) {
      const v = profile[rowBase + j];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const mid = (lo + hi) / 2;
    const increasing = profile[rowBase + S] >= profile[rowBase];
    let sCross = 0;
    for (let j = 1; j <= S; j++) {
      const v0 = profile[rowBase + j - 1];
      const v1 = profile[rowBase + j];
      const hit = increasing
        ? (v0 - mid) * (v1 - mid) <= 0 && v1 >= v0
        : (v0 - mid) * (v1 - mid) <= 0 && v1 <= v0;
      if (hit && v1 !== v0) {
        const tt = (mid - v0) / (v1 - v0);
        sCross = grid[j - 1] + tt * ds;
        break;
      }
    }
    const cx = bx + n.x * sCross;
    const cy = by + n.y * sCross;
    phases[k] = group.axis === 'H' ? mod1(cx) : mod1(cy);
  }

  // 主 ESF：逐 bin 跨扫描线中位数，按极性定向为暗→亮。
  const medianEsf = new Float64Array(stride);
  const col = new Array<number>(rows);
  for (let j = 0; j <= S; j++) {
    for (let k = 0; k < rows; k++) col[k] = profile[k * stride + j];
    medianEsf[j] = median(col);
  }
  const polarity = medianEsf[S] >= medianEsf[0] ? 1 : -1;
  const oriented = new Float64Array(stride);
  for (let j = 0; j <= S; j++) oriented[j] = polarity === 1 ? medianEsf[j] : 1 - medianEsf[j];

  const summary = summarizeEsfGrid(grid, oriented);

  // Bootstrap：重采样扫描线 → 均值 ESF → 鲁棒 σ 分布。
  const rand = rng(seed + hashString(group.id) % 100000);
  const sigmaBoot: number[] = [];
  const bootEsf = new Float64Array(stride);
  for (let b = 0; b < bootstraps; b++) {
    for (let j = 0; j <= S; j++) {
      let acc = 0;
      for (let k = 0; k < rows; k++) acc += profile[Math.floor(rand() * rows) * stride + j];
      bootEsf[j] = polarity === 1 ? acc / rows : 1 - acc / rows;
    }
    sigmaBoot.push(robustSigmaFromEsf(grid, bootEsf));
  }
  const sigmaCi = percentileCi(sigmaBoot, 0.95);
  const f50Ci: [number, number] = [mtf50FromSigma(sigmaCi[1]), mtf50FromSigma(sigmaCi[0])];

  const phaseHist = phaseHistogram(phases);
  const coveredBins = phaseHist.filter(b => b.count > 0).length;
  const phaseSpan = Math.max(...phases) - Math.min(...phases);

  // 可靠频段：低频端保守取 0.05 cyc/px（≈1/(2R) 频率尺度）；高频端取窗化 MTF=0.12 crossing，
  // 并被 Nyquist(0.5) 约束。
  const hiCross = crossingX(summary.mtfEmp.map(p => ({ x: p.f, y: p.m })), 0.12);
  const reliableHi = clamp(hiCross, 0.15, 0.5);
  const bandPx: [number, number] = [0.05, reliableHi];

  const um = umPerPixel != null && Number.isFinite(umPerPixel) && umPerPixel > 0 ? umPerPixel : null;
  const lengthUm = um != null ? length * um : null;
  const mtf50Um = um != null ? summary.mtf50Emp / um : null;
  const mtf50UmCi: [number, number] | null = um != null ? [f50Ci[0] / um, f50Ci[1] / um] : null;

  return {
    groupId: group.id,
    axis: group.axis,
    photoId: photo.id,
    lengthPx: length,
    lengthUm,
    scanLines: rows,
    sigmaPx: summary.sigmaPx,
    sigmaCi,
    fitSigmaPx: summary.fitSigmaPx,
    sigmaSamples: sigmaBoot,
    mtf50Px: summary.mtf50Emp,
    mtf50Ci: f50Ci,
    mtf50ParamPx: mtf50FromSigma(summary.sigmaPx),
    mtf50Um,
    mtf50UmCi,
    mtf: summary.mtfEmp,
    mtfParam: gaussianMtf(summary.sigmaPx),
    esf: grid.map((s, j) => ({ s, v: clamp(oriented[j], -0.05, 1.05), n: rows })),
    phaseHist,
    phaseCoverage: coveredBins / phaseHist.length,
    phaseSpan,
    contrast: summary.contrast,
    fitResidual: summary.fitResidual,
    noiseFloor: summary.noiseFloor,
    band: { px: bandPx, um: um != null ? [bandPx[0] / um, bandPx[1] / um] : null },
    samples: rows * stride,
  };
}

/** 从测量结果的 ESF 重建 LSF（供融合证据图）。 */
export function lsfFromEsf(esf: EsfPoint[]): { grid: number[]; lsf: Float64Array; ds: number } {
  const grid = esf.map(p => p.s);
  const ds = grid.length > 1 ? grid[1] - grid[0] : 0.1;
  const values = Float64Array.from(esf.map(p => p.v));
  return { grid, lsf: derivativeLsf(grid, values), ds };
}

function sampleBilinear(gray: Float32Array, width: number, height: number, x: number, y: number): number {
  const cx = Math.max(0, Math.min(width - 1, x));
  const cy = Math.max(0, Math.min(height - 1, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;
  const v00 = gray[y0 * width + x0];
  const v10 = gray[y0 * width + x1];
  const v01 = gray[y1 * width + x0];
  const v11 = gray[y1 * width + x1];
  return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export type { Axis, Band };
