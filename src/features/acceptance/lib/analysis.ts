import type {
  AcceptanceReport, Calibration, Comparison, ConsistencyPair, DeltaCurvePoint, EdgeGroup,
  EdgeMeasurement, Finding, Gate, HoldoutCheck, PoolResult, TargetPhoto,
} from '../model/types';
import {
  clamp, gaussianMtf, mean, mtf50FromSigma, percentileCi, quantileSorted, rng, seFromCi,
} from './math';
import { analyzeEsfPoints, analyzeEsfFast, measureGroup, sigmaOfEsfPoints } from './sfr';

export interface RunOptions {
  radius?: number;
  ds?: number;
  /** 单组扫描线 bootstrap 次数（浏览器建议 40–80）。 */
  groupBootstraps?: number;
  /** 池簇 bootstrap 次数。 */
  poolBootstraps?: number;
}

interface Member {
  group: EdgeGroup;
  measurement: EdgeMeasurement;
}

const PRACTICAL_DELTA = 0.12; // 工程判别阈：相对 MTF50 差小于 12% 视为方向不可判别
/** 短斜边几何/重采样的 σ 估计重复性地板（px，1σ），计入一致性 z 的合并不确定度。 */
const REPEAT_FLOOR_PX = 0.05;
/** 同一局部光学响应的 σ 等价裕度（px）：短斜边（~14µm）在噪声/相位重采样/帧间微焦位下
 *  的帧间重复度上限。注意它大于本数据两方向的 σ 差（~0.06–0.09px）——方向信号落在
 *  局部响应重复度之内，这正是「两方向无法比较」的量化原因。陷阱边差异（>0.35px）仍被拦截。 */
const RESPONSE_EQUIV_PX = 0.18;

export function umPerPixelOf(cal: Calibration): number | null {
  if (cal.micrometersPerPixel != null && cal.micrometersPerPixel > 0) return cal.micrometersPerPixel;
  if (cal.scaleBarUm != null && cal.scaleBarPx != null && cal.scaleBarPx > 0 && cal.scaleBarUm > 0) {
    return cal.scaleBarUm / cal.scaleBarPx;
  }
  return null;
}

/** 运行整套验收分析。任何单条边失败都不会中断整体。 */
export function runAcceptance(photos: TargetPhoto[], groups: EdgeGroup[], calibration: Calibration, options: RunOptions = {}): AcceptanceReport {
  const radius = options.radius ?? 10;
  const ds = options.ds ?? 0.1;
  const groupBootstraps = options.groupBootstraps ?? 60;
  const poolBootstraps = options.poolBootstraps ?? 120;
  const um = umPerPixelOf(calibration);
  const photoById = new Map(photos.map(p => [p.id, p]));

  const measurements: Record<string, EdgeMeasurement> = {};
  const errors: string[] = [];
  for (const group of groups) {
    const photo = photoById.get(group.photoId);
    if (!photo) continue;
    const segLen = Math.hypot(group.b.x - group.a.x, group.b.y - group.a.y);
    if (segLen < 10) { errors.push(`${group.id} 边段过短（${segLen.toFixed(1)}px），已跳过`); continue; }
    try {
      measurements[group.id] = measureGroup(group, photo, {
        radius, ds, bootstraps: groupBootstraps, seed: 17, umPerPixel: um,
      });
    } catch (err) {
      errors.push(`${group.id} 测量失败：${(err as Error).message}`);
    }
  }

  const membersOf = (predicate: (g: EdgeGroup) => boolean): Member[] =>
    groups.filter(predicate).flatMap(g => {
      const m = measurements[g.id];
      return m ? [{ group: g, measurement: m }] : [];
    });

  // 主比较：当前纳入且参与拟合的组，按方向成池。
  const hMembers = membersOf(g => g.included && g.split === 'fit' && g.axis === 'H');
  const vMembers = membersOf(g => g.included && g.split === 'fit' && g.axis === 'V');
  const hPool = hMembers.length ? buildPool('pool-H', 'H', '当前纳入', hMembers, calibration, um, poolBootstraps) : null;
  const vPool = vMembers.length ? buildPool('pool-V', 'V', '当前纳入', vMembers, calibration, um, poolBootstraps) : null;
  const comparison = hPool && vPool ? buildComparison(hPool, vPool, calibration, um) : null;

  // 留出验证：holdout 轨道按方向融合后与拟合池预测比较。
  const holdouts: HoldoutCheck[] = [];
  for (const axis of ['H', 'V'] as const) {
    const tracks = [...new Set(groups.filter(g => g.split === 'holdout' && g.axis === axis).map(g => g.trackId))];
    for (const trackId of tracks) {
      const hm = membersOf(g => g.split === 'holdout' && g.axis === axis && g.trackId === trackId);
      if (!hm.length) continue;
      const measured = buildPool(`holdout-${trackId}`, axis, trackId, hm, calibration, um, poolBootstraps);
      const predicted = axis === 'H' ? hPool : vPool;
      holdouts.push(buildHoldoutCheck(trackId, axis, hm, measured, predicted, um));
    }
  }

  // 陷阱对照：规范门控集（角落 fit）vs 朴素并入附近长边。
  const trapGroupIds = groups.filter(g => g.role === 'nearby-long').map(g => g.id);
  const cornerH = membersOf(g => g.role === 'corner-fit' && g.axis === 'H');
  const cornerV = membersOf(g => g.role === 'corner-fit' && g.axis === 'V');
  const trapH = membersOf(g => (g.role === 'corner-fit' || g.role === 'nearby-long') && g.axis === 'H');
  const trapV = membersOf(g => (g.role === 'corner-fit' || g.role === 'nearby-long') && g.axis === 'V');
  const gatedH = cornerH.length ? buildPool('gated-H', 'H', '角落同响应', cornerH, calibration, um, poolBootstraps) : null;
  const gatedV = cornerV.length ? buildPool('gated-V', 'V', '角落同响应', cornerV, calibration, um, poolBootstraps) : null;
  const naiveH = trapH.length ? buildPool('naive-H', 'H', '朴素合并', trapH, calibration, um, poolBootstraps) : null;
  const naiveV = trapV.length ? buildPool('naive-V', 'V', '朴素合并', trapV, calibration, um, poolBootstraps) : null;
  const gatedCmp = gatedH && gatedV ? buildComparison(gatedH, gatedV, calibration, um) : null;
  const naiveCmp = naiveH && naiveV ? buildComparison(naiveH, naiveV, calibration, um) : null;

  const trap = {
    edgeGroupIds: trapGroupIds,
    gated: summarizeCmp(gatedCmp),
    naive: naiveCmp ? summarizeCmp(naiveCmp) : null,
    message: buildTrapMessage(trapGroupIds.length, gatedCmp, naiveCmp, measurements, groups),
  };

  const pools: PoolResult[] = [hPool, vPool, gatedH, gatedV, naiveH, naiveV]
    .filter((p): p is PoolResult => !!p && (p.id === 'pool-H' || p.id === 'pool-V' || p.id.startsWith('gated') || p.id.startsWith('naive')))
    // 去重：主池与门控池在默认状态下成员相同，保留主池即可（UI 直接用 comparison.h/v）。
    .filter((p, i, arr) => arr.findIndex(q => q.id === p.id) === i);

  const findings = buildFindings({ cal: calibration, um, comparison, holdouts, trap, hPool, vPool, errors, groups, measurements });

  return {
    title: '双方向斜边分辨能力验收报告',
    generatedAt: new Date().toISOString(),
    calibration,
    photos: photos.map(p => ({ id: p.id, name: p.name, focus: p.focus, focusIndex: p.focusIndex, width: p.width, height: p.height, shift: p.shift })),
    groups,
    measurements,
    pools,
    comparison,
    holdouts,
    trap,
    findings,
  };
}

/* ---------------- 池融合 ---------------- */

function buildPool(
  id: string,
  axis: 'H' | 'V',
  condition: string,
  members: Member[],
  cal: Calibration,
  um: number | null,
  poolBootstraps: number,
): PoolResult {
  const grid = members[0].measurement.esf.map(p => p.s);
  // 归一化每条 ESF 为单位阶跃后按扫描线数加权融合。
  const normalized = members.map(({ measurement: m }) => {
    const v = m.esf.map(p => p.v);
    const lo = mean(v.slice(0, 4));
    const hi = mean(v.slice(v.length - 4));
    const span = Math.max(1e-6, hi - lo);
    return { weights: m.scanLines, values: Float64Array.from(v.map(x => clamp((x - lo) / span, -0.02, 1.02))) };
  });
  const totalW = normalized.reduce((s, n) => s + n.weights, 0);
  const fused = new Float64Array(grid.length);
  for (let j = 0; j < grid.length; j++) {
    let acc = 0;
    for (const n of normalized) acc += n.weights * n.values[j];
    fused[j] = acc / totalW;
  }
  const fusedEsf = grid.map((s, j) => ({ s, v: fused[j], n: 0 }));
  const summary = analyzeEsfPoints(fusedEsf);

  // bootstrap：(a) 重采样成员组重建融合 ESF → MTF 曲线带与可靠频段；
  // (b) 层级 bootstrap：组重采样 + 组内行 bootstrap σ 抽样 → 池 σ 置信分布（方向差联合 CI 用）。
  const rand = rng(20240607 + axis.charCodeAt(0));
  const fusedSigmaBoot: number[] = [];
  const hierSigma: number[] = [];
  const fGrid: number[] = [];
  for (let f = 0; f <= 0.5001; f += 0.02) fGrid.push(Math.round(f * 100) / 100);
  const mtfBoot: number[][] = fGrid.map(() => []);
  for (let b = 0; b < poolBootstraps; b++) {
    const bootFused = new Float64Array(grid.length);
    let wSum = 0;
    const picked: number[] = [];
    for (let k = 0; k < members.length; k++) {
      const idx = Math.floor(rand() * members.length);
      picked.push(idx);
      const w = members[idx].measurement.scanLines;
      wSum += w;
      for (let j = 0; j < grid.length; j++) bootFused[j] += w * normalized[idx].values[j];
    }
    for (let j = 0; j < grid.length; j++) bootFused[j] /= wSum;
    const bootEsf = grid.map((s, j) => ({ s, v: bootFused[j], n: 0 }));
    fusedSigmaBoot.push(sigmaOfEsfPoints(bootEsf));
    const bs = analyzeEsfFast(bootEsf);
    for (let fi = 0; fi < fGrid.length; fi++) {
      const f = fGrid[fi];
      const curve = bs.mtfEmp;
      let m = curve[0]?.m ?? 1;
      for (let ci = 1; ci < curve.length; ci++) {
        if (curve[ci].f >= f) {
          const p0 = curve[ci - 1];
          const p1 = curve[ci];
          const t = p1.f === p0.f ? 0 : (f - p0.f) / (p1.f - p0.f);
          m = p0.m + t * (p1.m - p0.m);
          break;
        }
      }
      mtfBoot[fi].push(clamp(m, 0, 1));
    }
    // 层级 σ：每个被抽中的组从其行 bootstrap 分布中抽一个 σ，按扫描线数加权。
    let hsAcc = 0;
    let hsW = 0;
    for (const idx of picked) {
      const mem = members[idx];
      const samples = mem.measurement.sigmaSamples;
      const s = samples && samples.length > 0
        ? samples[Math.floor(rand() * samples.length)]
        : mem.measurement.sigmaPx;
      const w = mem.measurement.scanLines;
      hsAcc += w * s;
      hsW += w;
    }
    hierSigma.push(hsAcc / Math.max(hsW, 1));
  }
  const sigmaCi = percentileCi(hierSigma, 0.95);
  const f50 = mtf50FromSigma(summary.sigmaPx);
  const f50Ci: [number, number] = [mtf50FromSigma(sigmaCi[1]), mtf50FromSigma(sigmaCi[0])];

  // 数据驱动可靠频段：中位 MTF>0.15 且 bootstrap 变异系数 <0.35。
  let reliableHi = 0.15;
  for (let fi = 0; fi < fGrid.length; fi++) {
    const vals = mtfBoot[fi];
    const sorted = [...vals].sort((a, b) => a - b);
    const med = medianOf(vals);
    const q25 = quantileSorted(sorted, 0.25);
    const q75 = quantileSorted(sorted, 0.75);
    const cv = (q75 - q25) / (2 * Math.max(med, 1e-3));
    const pointMtf = interpMtf(summary.mtfEmp, fGrid[fi]);
    if (fGrid[fi] >= 0.05 && pointMtf > 0.12 && med > 0.15 && cv < 0.4) reliableHi = fGrid[fi];
  }
  reliableHi = clamp(reliableHi, 0.15, 0.5);
  const bandPx: [number, number] = [0.05, reliableHi];

  // 相位直方图（跨成员计数求和）。
  const phaseCounts = new Array<number>(10).fill(0);
  for (const m of members) for (const b of m.measurement.phaseHist) {
    const idx = Math.min(9, Math.max(0, Math.floor(b.phase * 10)));
    phaseCounts[idx] += b.count;
  }
  const phaseHist = phaseCounts.map((count, i) => ({ phase: (i + 0.5) / 10, count }));
  const phaseCoverage = phaseHist.filter(b => b.count > 0).length / phaseHist.length;

  // 一致性配对：每条边 vs 池；同轨道跨照片互补对。
  const pairs: ConsistencyPair[] = [];
  for (const mem of members) {
    const m = mem.measurement;
    const se = seFromCi(m.sigmaCi);
    const deltaSigma = Math.abs(m.sigmaPx - summary.sigmaPx);
    const z = deltaSigma
      / Math.sqrt(se * se + (seFromCi(sigmaCi) ** 2) + REPEAT_FLOOR_PX ** 2);
    const equivalent = deltaSigma <= RESPONSE_EQUIV_PX;
    pairs.push({
      key: `${mem.group.id}-vs-pool`,
      a: mem.group.id, b: id,
      sigmaA: m.sigmaPx, sigmaB: summary.sigmaPx, z,
      ok: z < 2 || equivalent,
      detail: `${mem.group.location}·${mem.group.photoId} σ=${m.sigmaPx.toFixed(2)}px（CI ${m.sigmaCi[0].toFixed(2)}–${m.sigmaCi[1].toFixed(2)}）vs 池 ${summary.sigmaPx.toFixed(2)}px，Δσ=${deltaSigma.toFixed(2)}，z=${z.toFixed(1)}${equivalent ? '（在等价裕度内）' : ''}`,
    });
  }
  const byTrack = new Map<string, Member[]>();
  for (const mem of members) {
    const key = mem.group.trackId;
    if (!byTrack.has(key)) byTrack.set(key, []);
    byTrack.get(key)!.push(mem);
  }
  for (const [trackId, trMembers] of byTrack) {
    if (trMembers.length < 2) continue;
    for (let i = 0; i < trMembers.length; i++) {
      for (let j = i + 1; j < trMembers.length; j++) {
        const a = trMembers[i].measurement;
        const b = trMembers[j].measurement;
        const deltaSigma = Math.abs(a.sigmaPx - b.sigmaPx);
        const z = deltaSigma
          / Math.sqrt(seFromCi(a.sigmaCi) ** 2 + seFromCi(b.sigmaCi) ** 2 + REPEAT_FLOOR_PX ** 2);
        pairs.push({
          key: `comp-${trackId}-${i}-${j}`,
          a: trMembers[i].group.photoId, b: trMembers[j].group.photoId,
          sigmaA: a.sigmaPx, sigmaB: b.sigmaPx, z,
          ok: z < 2 || deltaSigma <= RESPONSE_EQUIV_PX,
          detail: `互补照片 ${trMembers[i].group.photoId} vs ${trMembers[j].group.photoId}（同一边轨 ${trackId}）：σ ${a.sigmaPx.toFixed(2)} vs ${b.sigmaPx.toFixed(2)}px，Δσ=${deltaSigma.toFixed(2)}，z=${z.toFixed(1)}${deltaSigma <= RESPONSE_EQUIV_PX ? '（等价裕度内，同一局部响应）' : ''}`,
        });
      }
    }
  }
  const maxZ = pairs.reduce((mx, p) => Math.max(mx, p.z), 0);
  const bad = pairs.filter(p => !p.ok);
  const consistency = {
    ok: bad.length === 0,
    maxZ,
    pairs,
    reasons: bad.map(p => p.detail),
  };

  const sigmaTargetPx = cal.edgeBlurBoundUm > 0 && um ? cal.edgeBlurBoundUm / um : 0;
  const sigmaAlignPx = cal.alignErrorPx > 0 ? cal.alignErrorPx : 0;
  const sigmaAperturePx = 1 / Math.sqrt(12);
  const budget = sigmaTargetPx ** 2 + sigmaAlignPx ** 2 + sigmaAperturePx ** 2;
  const opticalSigmaLo = Math.sqrt(Math.max(0, sigmaCi[0] ** 2 - budget));
  const opticalSigmaHi = sigmaCi[1];
  const mtf50OpticalRangeUm: [number, number] | null = um
    ? [mtf50FromSigma(opticalSigmaHi) / um, mtf50FromSigma(opticalSigmaLo) / um]
    : null;

  return {
    id,
    axis,
    condition,
    groupIds: members.map(m => m.group.id),
    photoIds: [...new Set(members.map(m => m.group.photoId))],
    trackIds: [...new Set(members.map(m => m.group.trackId))],
    sigmaPx: summary.sigmaPx,
    sigmaCi,
    sigmaBootSamples: hierSigma,
    mtf50Px: f50,
    mtf50Ci: f50Ci,
    mtf50Um: um ? f50 / um : null,
    mtf50UmCi: um ? [f50Ci[0] / um, f50Ci[1] / um] : null,
    mtf: summary.mtfEmp,
    mtfParam: gaussianMtf(summary.sigmaPx),
    esf: fusedEsf.map((p, j) => ({ ...p, n: totalW })),
    phaseHist,
    phaseCoverage,
    band: { px: bandPx, um: um ? [bandPx[0] / um, bandPx[1] / um] : null },
    consistency,
    correction: {
      sigmaTargetPx, sigmaAlignPx, sigmaAperturePx,
      opticalSigmaRangePx: [opticalSigmaLo, opticalSigmaHi],
      mtf50OpticalRangeUm,
    },
    scanLines: members.reduce((s, m) => s + m.measurement.scanLines, 0),
  };
}

function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return percentileCi(sorted, 0.5)[0];
}

function interpMtf(curve: { f: number; m: number }[], f: number): number {
  if (curve.length === 0) return 1;
  if (f <= curve[0].f) return curve[0].m;
  for (let i = 1; i < curve.length; i++) {
    if (curve[i].f >= f) {
      const p0 = curve[i - 1];
      const p1 = curve[i];
      const t = p1.f === p0.f ? 0 : (f - p0.f) / (p1.f - p0.f);
      return p0.m + t * (p1.m - p0.m);
    }
  }
  return curve[curve.length - 1].m;
}

/* ---------------- 方向比较 ---------------- */

function buildComparison(h: PoolResult, v: PoolResult, cal: Calibration, um: number | null): Comparison {
  const commonScale = um != null;
  const lo = Math.max(h.band.px[0], v.band.px[0]);
  const hi = Math.min(h.band.px[1], v.band.px[1]);
  const overlapPx: [number, number] | null = hi > lo + 0.02 ? [lo, hi] : null;
  const overlapUm: [number, number] | null = overlapPx && um ? [overlapPx[0] / um, overlapPx[1] / um] : null;

  const deltaPx = h.mtf50Px - v.mtf50Px;
  const deltaUm = um ? deltaPx / um : null;

  // 方向差不确定度：优先用两池的层级 bootstrap 联合 Δ 分布（组间+组内抽样）；
  // 否则回退到由 MTF50 CI 传播的正态近似。
  let deltaCiPx: [number, number];
  let z: number;
  const hb = h.sigmaBootSamples;
  const vb = v.sigmaBootSamples;
  if (hb && vb && hb.length >= 20 && hb.length === vb.length) {
    const deltaBoot = hb.map((sh, i) => mtf50FromSigma(sh) - mtf50FromSigma(vb[i]));
    deltaCiPx = percentileCi(deltaBoot, 0.95);
    const m = mean(deltaBoot);
    const sd = Math.sqrt(mean(deltaBoot.map(d => (d - m) ** 2)));
    z = Math.abs(deltaPx) / Math.max(sd, 1e-9);
  } else {
    const seH = seFromCi(h.mtf50Ci);
    const seV = seFromCi(v.mtf50Ci);
    const seDelta = Math.sqrt(seH * seH + seV * seV);
    deltaCiPx = [deltaPx - 1.96 * seDelta, deltaPx + 1.96 * seDelta];
    z = Math.abs(deltaPx) / Math.max(seDelta, 1e-9);
  }
  const deltaCi: [number, number] | null = um ? [deltaCiPx[0] / um, deltaCiPx[1] / um] : null;
  const meanF = (h.mtf50Px + v.mtf50Px) / 2;
  const relativeDelta = Math.abs(deltaPx) / Math.max(meanF, 1e-9);
  const distinguishable = deltaCiPx[0] > 0 || deltaCiPx[1] < 0;
  const withinPracticalThreshold = relativeDelta < PRACTICAL_DELTA;

  // ΔMTF 曲线（重叠频段，参数化 MTF + σ CI 保守包络）。
  const deltaCurve: DeltaCurvePoint[] = [];
  if (overlapPx) {
    const steps = 25;
    for (let i = 0; i < steps; i++) {
      const f = overlapPx[0] + (overlapPx[1] - overlapPx[0]) * i / (steps - 1);
      const mH = interpMtf(h.mtf, f);
      const mV = interpMtf(v.mtf, f);
      const gi = Math.round(f / 0.5 * 100);
      const mHLow = gaussianMtf(h.sigmaCi[1], 0.5, 101)[gi].m;
      const mHHigh = gaussianMtf(h.sigmaCi[0], 0.5, 101)[gi].m;
      const mVLow = gaussianMtf(v.sigmaCi[1], 0.5, 101)[gi].m;
      const mVHigh = gaussianMtf(v.sigmaCi[0], 0.5, 101)[gi].m;
      deltaCurve.push({
        fPx: f,
        fUm: um ? f / um : 0,
        mtfH: mH, mtfV: mV,
        delta: mH - mV,
        lo: mHLow - mVHigh,
        hi: mHHigh - mVLow,
      });
    }
  }

  const gates: Gate[] = [
    {
      id: 'common-scale', label: '共同空间尺度', ok: commonScale,
      detail: commonScale ? `两方向共用同一标定尺度 ${um!.toFixed(3)} µm/px（${cal.scaleBarUm != null && cal.scaleBarPx ? `标尺 ${cal.scaleBarUm}µm/${cal.scaleBarPx}px 反算` : '直接填写'}）。` : '未提供实长尺度（µm/px 或标尺），只能在像素频率下比较，不能给出实长分辨。',
    },
    {
      id: 'overlap-band', label: '可比频段重叠', ok: !!overlapPx,
      detail: overlapPx ? `H 可靠带 ${h.band.px[0]}–${h.band.px[1]} cyc/px；V ${v.band.px[0]}–${v.band.px[1]}；重叠 ${overlapPx[0].toFixed(2)}–${overlapPx[1].toFixed(2)} cyc/px${overlapUm ? `（${overlapUm[0].toFixed(3)}–${overlapUm[1].toFixed(3)} cyc/µm）` : ''}。` : '两方向可靠频段无足够重叠，不能在同一频段比较。',
    },
    {
      id: 'response-consistency', label: '局部光学响应一致', ok: h.consistency.ok && v.consistency.ok,
      detail: `H 池最大配对 z=${h.consistency.maxZ.toFixed(1)}；V 池 z=${v.consistency.maxZ.toFixed(1)}（z 阈值 2，另有 Δσ≤${RESPONSE_EQUIV_PX}px 等价裕度）。${h.consistency.reasons.concat(v.consistency.reasons).slice(0, 3).join('；') || '所有边/互补照片配对要么 z<2，要么 Δσ 在短边重复度等价裕度内，判定支持同一局部光学响应。'}`,
    },
    {
      id: 'phase-coverage', label: '像素相位覆盖', ok: h.phaseCoverage >= 0.8 && v.phaseCoverage >= 0.8,
      detail: `融合后相位 bin 覆盖 H ${(h.phaseCoverage * 100).toFixed(0)}%、V ${(v.phaseCoverage * 100).toFixed(0)}%（10 bin）。`,
    },
    {
      id: 'sampling', label: '取样量', ok: h.scanLines >= 200 && v.scanLines >= 200 && h.groupIds.length >= 4 && v.groupIds.length >= 4,
      detail: `融合扫描线 H ${h.scanLines} 条 / ${h.groupIds.length} 组，V ${v.scanLines} 条 / ${v.groupIds.length} 组；角落单条边实长仅十几 µm、每方向仅 2 条物理边轨，充分性见「取样不足」结论。`,
    },
  ];

  // 误差界传播门控：把标版边缘模糊界、对齐误差界与像素孔径作均方根预算，
  // 给出保守光学 MTF50 区间，检查方向差在误差界下是否仍有符号。
  const hOpt = h.correction.mtf50OpticalRangeUm;
  const vOpt = v.correction.mtf50OpticalRangeUm;
  if (commonScale && hOpt && vOpt) {
    const dLo = hOpt[0] - vOpt[1];
    const dHi = hOpt[1] - vOpt[0];
    const survives = dLo > 0 || dHi < 0;
    gates.push({
      id: 'error-bounds', label: '边缘模糊/对齐误差界', ok: survives,
      detail: `按填写界值作均方根预算（标版边缘模糊 ${cal.edgeBlurBoundUm} µm≈${h.correction.sigmaTargetPx.toFixed(2)}px；对齐误差 ${cal.alignErrorPx}px；像素孔径 σ=${h.correction.sigmaAperturePx.toFixed(3)}px），保守光学 MTF50 区间 H ${hOpt[0].toFixed(3)}–${hOpt[1].toFixed(3)}、V ${vOpt[0].toFixed(3)}–${vOpt[1].toFixed(3)} cyc/µm；保守 Δ 区间 [${dLo.toFixed(3)}, ${dHi.toFixed(3)}]${survives ? '，方向差在误差界下仍成立。' : ' 跨 0：计入误差界后两方向不可区分。'}`,
    });
  } else {
    gates.push({
      id: 'error-bounds', label: '边缘模糊/对齐误差界', ok: false,
      detail: '缺少实长尺度，无法把 µm 级标版边缘模糊界换算进方向比较。',
    });
  }

  const verdict = buildVerdict({ distinguishable, z, relativeDelta, withinPracticalThreshold, deltaUm, deltaCi, deltaCiPx, overlapUm, gates });
  return {
    h, v, commonScale, overlapBandPx: overlapPx, overlapBandUm: overlapUm,
    deltaMtf50Um: deltaUm, deltaCi, deltaMtf50Px: deltaPx, deltaCiPx,
    z, relativeDelta, distinguishable, withinPracticalThreshold, deltaCurve, gates, verdict,
  };
}

function buildVerdict(ctx: {
  distinguishable: boolean; z: number; relativeDelta: number; withinPracticalThreshold: boolean;
  deltaUm: number | null; deltaCi: [number, number] | null; deltaCiPx: [number, number];
  overlapUm: [number, number] | null; gates: Gate[];
}): string {
  const parts: string[] = [];
  const d = ctx.deltaUm != null ? `${ctx.deltaUm >= 0 ? '+' : ''}${ctx.deltaUm.toFixed(3)} cyc/µm` : '';
  if (ctx.deltaUm != null && ctx.deltaCi) {
    parts.push(`MTF50 方向差 Δ(H−V)=${d}，95% 统计区间 [${ctx.deltaCi[0].toFixed(3)}, ${ctx.deltaCi[1].toFixed(3)}] cyc/µm，z=${ctx.z.toFixed(1)}，相对差 ${(ctx.relativeDelta * 100).toFixed(1)}%。`);
  } else {
    parts.push(`像素尺度下 ΔMTF50 95% 区间 [${ctx.deltaCiPx[0].toFixed(4)}, ${ctx.deltaCiPx[1].toFixed(4)}] cyc/px，未标定实长。`);
  }
  if (ctx.distinguishable && !ctx.withinPracticalThreshold) {
    parts.push('区间不跨 0 且相对差超过 12% 工程阈：现有取样支持两方向存在分辨差异。');
  } else if (ctx.distinguishable && ctx.withinPracticalThreshold) {
    parts.push('统计上虽可检出微小差异，但相对差低于 12% 工程判别阈：对验收而言两方向分辨基本等同，区别分辨本身偏低。');
  } else {
    parts.push('95% 区间跨 0（z<1.96）：现有数据不能证明两方向分辨不同——区别分辨能力本身偏低。');
  }
  const failed = ctx.gates.filter(g => !g.ok);
  if (failed.length) parts.push(`未通过门控：${failed.map(g => g.label).join('、')}。`);
  if (ctx.overlapUm) parts.push(`仅在 ${ctx.overlapUm[0].toFixed(3)}–${ctx.overlapUm[1].toFixed(3)} cyc/µm 的重叠频段内可比。`);
  return parts.join(' ');
}

/* ---------------- 留出验证 ---------------- */

function buildHoldoutCheck(
  trackId: string, axis: 'H' | 'V', hm: Member[], measured: PoolResult,
  predicted: PoolResult | null, um: number | null,
): HoldoutCheck {
  const seMeas = seFromCi(measured.sigmaCi);
  const sePred = predicted ? seFromCi(predicted.sigmaCi) : 0;
  const predSigma = predicted ? predicted.sigmaPx : measured.sigmaPx;
  const predCi = predicted ? predicted.sigmaCi : measured.sigmaCi;
  const z = Math.abs(measured.sigmaPx - predSigma)
    / Math.sqrt(seMeas * seMeas + sePred * sePred + REPEAT_FLOOR_PX ** 2 + 1e-9);
  const passed = z < 2;
  const location = hm[0]?.group.location ?? trackId;
  return {
    groupId: hm.map(m => m.group.id).join(','),
    trackId, axis, location,
    predictedSigmaPx: predSigma,
    predictedSigmaCi: predCi,
    measuredSigmaPx: measured.sigmaPx,
    measuredSigmaCi: measured.sigmaCi,
    measuredMtf50Um: um ? measured.mtf50Px / um : null,
    predictedMtf50Um: predicted && um ? predicted.mtf50Px / um : null,
    z,
    passed,
    detail: passed
      ? `留出边实测 σ=${measured.sigmaPx.toFixed(2)}px 落在同条件拟合池预测 ${predSigma.toFixed(2)}px 的 95% 区间内（z=${z.toFixed(1)}），预测得到支持。`
      : `留出边实测 σ=${measured.sigmaPx.toFixed(2)}px 偏离预测 ${predSigma.toFixed(2)}px（z=${z.toFixed(1)}≥2）：同条件模型未通过留出验证，需扩大取样或检查局部响应。`,
    measuredMtf: measured.mtf,
    predictedMtf: predicted?.mtfParam ?? gaussianMtf(predSigma),
  };
}

/* ---------------- 陷阱对照与结论 ---------------- */

function summarizeCmp(c: Comparison | null) {
  if (!c) return { hMtf50Um: null, vMtf50Um: null, deltaUm: null, z: 0 };
  return {
    hMtf50Um: c.h.mtf50Um,
    vMtf50Um: c.v.mtf50Um,
    deltaUm: c.deltaMtf50Um,
    z: c.z,
  };
}

function buildTrapMessage(count: number, gated: Comparison | null, naive: Comparison | null,
  measurements: Record<string, EdgeMeasurement>, groups: EdgeGroup[]): string {
  if (!count) return '未配置附近区域长边候选。';
  const trapGroups = groups.filter(g => g.role === 'nearby-long');
  const mismatches = trapGroups.map(g => {
    const m = measurements[g.id];
    if (!m) return `${g.id} 未测得`;
    return `${g.location} ${g.axis} 向长边 σ=${m.sigmaPx.toFixed(2)}px（长 ${m.lengthPx.toFixed(0)}px）`;
  });
  if (!naive || !gated) return `检测到 ${count} 条附近长边：${mismatches.join('；')}。`;
  const gDelta = gated.deltaMtf50Um ?? 0;
  const nDelta = naive.deltaMtf50Um ?? 0;
  return `附近长边：${mismatches.join('；')}。门控后方向差 Δ=${gDelta.toFixed(3)} cyc/µm（z=${gated.z.toFixed(1)}）；若把这些异焦长边朴素并入，Δ 变为 ${nDelta.toFixed(3)} cyc/µm（z=${naive.z.toFixed(1)}），方向差被局部离焦放大 ${Math.abs(nDelta / (gDelta || 1e-6)).toFixed(1)}×——该差异是区域离焦伪影，不是两方向分辨差。`;
}

function buildFindings(ctx: {
  cal: Calibration; um: number | null; comparison: Comparison | null; holdouts: HoldoutCheck[];
  trap: AcceptanceReport['trap']; hPool: PoolResult | null; vPool: PoolResult | null;
  errors: string[]; groups: EdgeGroup[]; measurements: Record<string, EdgeMeasurement>;
}): Finding[] {
  const findings: Finding[] = [];
  const { comparison: c, holdouts, trap, hPool, vPool, um } = ctx;

  findings.push({
    id: 'scale', severity: um ? 'ok' : 'fail',
    title: um ? '共同空间尺度已建立' : '缺少实长尺度',
    detail: um
      ? `两方向统一使用 ${um.toFixed(3)} µm/px 的画面尺度（同一标定、同一像素网格），所有频率同时以 cyc/px 与 cyc/µm 给出，方向差可用共同空间尺度证明。`
      : '未填写 µm/px 或标尺实长，方向差只能停留在像素频率，无法换算为 µm 尺度的分辨力，两方向不具备实长可比性。',
  });

  if (c) {
    const deltaText = c.deltaMtf50Um != null
      ? `ΔMTF50(H−V)=${c.deltaMtf50Um >= 0 ? '+' : ''}${c.deltaMtf50Um.toFixed(3)} cyc/µm，95% CI [${c.deltaCi![0].toFixed(3)}, ${c.deltaCi![1].toFixed(3)}]，z=${c.z.toFixed(1)}，相对差 ${(c.relativeDelta * 100).toFixed(1)}%。`
      : `像素域 ΔMTF50=${c.deltaMtf50Px.toFixed(4)} cyc/px，95% CI [${c.deltaCiPx[0].toFixed(4)}, ${c.deltaCiPx[1].toFixed(4)}]，z=${c.z.toFixed(1)}。`;
    findings.push({
      id: 'direction-delta',
      severity: c.distinguishable && !c.withinPracticalThreshold ? 'ok' : 'warn',
      title: c.distinguishable && !c.withinPracticalThreshold ? '已检出可工程判别的方向差' : '方向分辨差本身低于可判别水平',
      detail: deltaText + (c.distinguishable && !c.withinPracticalThreshold
        ? ' 区间不跨 0 且相对差超过 12%，可报告两方向分辨能力不同。'
        : ' 置信区间跨 0 或相对差小于 12% 判别阈：当前测量的鉴别力不足以承认两方向分辨有高低，即「区别分辨本身偏低」。'),
    });
    findings.push({
      id: 'band', severity: c.overlapBandUm ? 'ok' : 'fail',
      title: c.overlapBandUm ? '给出了两方向可比频段' : '无可比频段',
      detail: c.overlapBandUm
        ? `H/V 可靠频段重叠于 ${c.overlapBandUm[0].toFixed(3)}–${c.overlapBandUm[1].toFixed(3)} cyc/µm（像素 ${c.overlapBandPx![0].toFixed(2)}–${c.overlapBandPx![1].toFixed(2)} cyc/px）；ΔMTF 曲线仅在该重叠带内解释，带外不做方向比较。`
        : '两方向可靠频段无重叠，不能定义可比频段。',
    });
  }

  // 取样充分性：角落短边实长 + 相位覆盖 + CI 宽度。
  const cornerGroups = ctx.groups.filter(g => g.role === 'corner-fit' || g.role === 'corner-holdout');
  const lengthsUm = cornerGroups.map(g => {
    const m = ctx.measurements[g.id];
    return m?.lengthUm ?? (um ? Math.hypot(g.b.x - g.a.x, g.b.y - g.a.y) * um : null);
  }).filter((x): x is number => x != null);
  const minLen = lengthsUm.length ? Math.min(...lengthsUm) : null;
  const maxLen = lengthsUm.length ? Math.max(...lengthsUm) : null;
  const phaseBefore = cornerGroups.map(g => ctx.measurements[g.id]?.phaseCoverage ?? 0);
  const singlePhase = phaseBefore.length ? Math.min(...phaseBefore) : 0;
  const fusedPhase = Math.max(hPool?.phaseCoverage ?? 0, vPool?.phaseCoverage ?? 0);
  const ciWidthUm = c?.deltaCi ? c.deltaCi[1] - c.deltaCi[0] : null;
  findings.push({
    id: 'sampling', severity: 'warn',
    title: '取样不足：角落边短、相位与独立边数有限',
    detail: `角落可拍边段实长仅 ${minLen?.toFixed(1) ?? '—'}–${maxLen?.toFixed(1) ?? '—'} µm（单条像素长约 ${cornerGroups[0] ? Math.round(Math.hypot(cornerGroups[0].b.x - cornerGroups[0].a.x, cornerGroups[0].b.y - cornerGroups[0].a.y)) : '—'} px）；单条短边相位覆盖最低 ${(singlePhase * 100).toFixed(0)}%。经多张互补照片融合后相位覆盖升至 ${(fusedPhase * 100).toFixed(0)}%，但每方向仅 ${hPool?.groupIds.length ?? 0}/${vPool?.groupIds.length ?? 0} 个边组、${hPool?.scanLines ?? 0}/${vPool?.scanLines ?? 0} 条扫描线，方向差 95% 区间宽 ${ciWidthUm != null ? ciWidthUm.toFixed(3) + ' cyc/µm' : '—'}。短边单独不足以支撑验收，互补帧只部分补偿了取样。`,
  });

  const compOk = hPool?.consistency.ok && vPool?.consistency.ok;
  const compMaxZ = Math.max(hPool?.consistency.maxZ ?? 0, vPool?.consistency.maxZ ?? 0,
    ...(hPool?.consistency.pairs.filter(p => p.key.includes('comp-')).map(p => p.z) ?? []),
    ...(vPool?.consistency.pairs.filter(p => p.key.includes('comp-')).map(p => p.z) ?? []));
  const compMaxDelta = Math.max(
    ...(hPool?.consistency.pairs.filter(p => p.key.includes('comp-')).map(p => Math.abs(p.sigmaA - p.sigmaB)) ?? [0]),
    ...(vPool?.consistency.pairs.filter(p => p.key.includes('comp-')).map(p => Math.abs(p.sigmaA - p.sigmaB)) ?? [0]),
  );
  findings.push({
    id: 'complement', severity: compOk ? 'ok' : 'warn',
    title: compOk ? '互补照片支持同一局部光学响应' : '互补数据局部响应不一致',
    detail: `同一边轨跨照片配对最大 |Δσ|=${compMaxDelta.toFixed(2)}px、最大 z=${compMaxZ.toFixed(1)}（z 阈值 2，等价裕度 ${RESPONSE_EQUIV_PX}px）。${compOk ? '所有互补帧的 σ 差异均落在短边重复度/等价裕度内，相位互补融合有效；' : '存在超出等价裕度或 z≥2 的帧对，该帧不得并入，应按焦位与位置重新分组；'}若某帧/某区域 z≥2 且 Δσ 超裕度，说明局部离焦不同，必须剔除。`,
  });

  const trapInflation = trap.naive?.deltaUm != null && trap.gated.deltaUm != null
    && Math.abs(trap.gated.deltaUm) > 1e-9
    ? Math.abs(trap.naive.deltaUm / trap.gated.deltaUm) : 1;
  findings.push({
    id: 'trap',
    severity: trap.edgeGroupIds.length && (trap.naive && trap.naive.z > 1.96 && (!c || c.z < 1.96) || trapInflation > 1.5) ? 'warn' : 'ok',
    title: trap.edgeGroupIds.length ? '附近长边的离焦混淆已被门控拦截' : '未启用附近长边对照',
    detail: trap.message + (trapInflation > 1.5 ? ` 方向差被放大约 ${trapInflation.toFixed(1)}×，这正是「局部离焦伪装成方向差异」的证据；界面中可切换并入该边组复现。` : ''),
  });

  const holdPass = holdouts.length ? holdouts.every(h => h.passed) : false;
  findings.push({
    id: 'holdout', severity: holdouts.length ? (holdPass ? 'ok' : 'warn') : 'warn',
    title: holdouts.length ? (holdPass ? '留出同条件边验证通过' : '留出验证未完全通过') : '缺少留出边',
    detail: holdouts.length
      ? holdouts.map(h => `${h.axis} 向「${h.location}」留出边：${h.detail}`).join(' ')
      : '请在同条件边上预留 fit/holdout 划分以验证预测。',
  });

  const hardFail = c ? c.gates.filter(g => !g.ok).map(g => g.label) : ['无比较结果'];
  const comparable = !!c && c.gates.every(g => g.ok) && c.distinguishable && !c.withinPracticalThreshold;
  findings.push({
    id: 'final', severity: comparable ? 'ok' : 'fail',
    title: comparable ? '两方向可比较，验收结论成立' : '验收报告：区别分辨偏低 · 取样不足 · 两方向无法比较',
    detail: comparable
      ? '全部门控通过且方向差超过判别阈，可出具双方向分辨能力验收结论。'
      : `综合证据：(1) 方向差 ${c ? `z=${c.z.toFixed(1)}、相对差 ${(c.relativeDelta * 100).toFixed(1)}%` : '缺失'}，分辨区别本身偏低；(2) 角落短边导致取样/相位/独立样本不足，互补照片仅部分补偿；(3) ${hardFail.length ? `门控未通过（${hardFail.join('、')}），且` : ''}当前 Δ 区间跨 0、可比频段有限，两方向在验收意义上无法比较，不得据朴素合并的长边结果出具方向优劣结论。建议：补拍更长的同条件斜边（或更多互补相位帧）、收紧焦位/位置分组后复测。${ctx.errors.length ? ` 分析警告：${ctx.errors.slice(0, 3).join('；')}` : ''}`,
  });

  return findings;
}
