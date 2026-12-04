import type { Point, Size } from '../../../shared/document';

/** 剖面方向（即要验收的分辨方向）：H = 沿画面 x 轴跨边（边近似竖直）；V = 沿 y 轴跨边（边近似水平）。 */
export type Axis = 'H' | 'V';

/** 共同空间尺度与误差界（由验收人填写 / 标版已知量）。 */
export interface Calibration {
  /** 实长尺度：每像素对应微米数。null 表示只有像素尺度，不能下实长结论。 */
  micrometersPerPixel: number | null;
  /** 画面上量取的标尺实长（µm）与像素跨度，用于由标尺反算尺度。 */
  scaleBarUm: number | null;
  scaleBarPx: number | null;
  /** 标版边缘自身模糊界：等效高斯 1σ 上界（µm）。 */
  edgeBlurBoundUm: number;
  /** 对齐误差界：多帧亚像素配准残差抖动 1σ 上界（px）。 */
  alignErrorPx: number;
}

export interface TargetPhoto {
  id: string;
  name: string;
  /** 焦位标签，例如「角落·相位 0」。 */
  focus: string;
  focusIndex: number;
  width: number;
  height: number;
  /** 灰度 0..1，分析引擎使用。 */
  gray: Float32Array;
  /** 浏览器画布显示用 RGBA（仅应用内存在；Node 报告脚本可不提供）。 */
  pixels?: Uint8ClampedArray;
  /** 该帧相对共同相位基准的亚像素平移（px），来自标版设计/配准。 */
  shift?: Point;
}

export type EdgeRole =
  | 'corner-fit'      // 角落短边·参与拟合
  | 'corner-holdout'  // 角落短边·留出验证
  | 'nearby-long'     // 附近区域稍长边（局部响应不同，陷阱）
  | 'detected'        // 自动检测候选
  | 'manual';         // 手工框选

export interface EdgeGroup {
  id: string;
  photoId: string;
  axis: Axis;
  /** 边段两端（像素坐标，沿边走向）。 */
  a: Point;
  b: Point;
  /** 物理边轨迹 ID：同一物理边在多张互补照片中的观测共享 trackId。 */
  trackId: string;
  /** 位置标签，例如「左上角角落」。 */
  location: string;
  /** 同条件键：焦位 + 位置/局部光学区。 */
  condition: string;
  role: EdgeRole;
  split: 'fit' | 'holdout';
  /** 是否纳入方向估计（陷阱边默认不纳入，可手动并入观察偏差）。 */
  included: boolean;
  /** 检测置信度 0..1（自动检测时）。 */
  confidence?: number;
  note?: string;
}

export interface EsfPoint {
  /** 沿剖面法线的坐标（px，相对边段拟合线）。 */
  s: number;
  /** 归一化灰度 0..1（已按极性定向为暗→亮）。 */
  v: number;
  /** 该 bin 内样本行数。 */
  n: number;
}

export interface MtfPoint {
  /** 空间频率（cyc/px）。 */
  f: number;
  /** MTF 0..1。 */
  m: number;
}

export interface PhaseBin {
  /** 相位 bin 中心 0..1。 */
  phase: number;
  count: number;
}

export interface Band {
  /** 可靠频段（cyc/px）。 */
  px: [number, number];
  /** 可靠频段（cyc/µm），无实长尺度时为 null。 */
  um: [number, number] | null;
}

export interface EdgeMeasurement {
  groupId: string;
  axis: Axis;
  photoId: string;
  lengthPx: number;
  lengthUm: number | null;
  scanLines: number;
  /** 等效边扩展 σ（px，高斯等效，含镜头/像素/标版/对齐）；支撑窗鲁棒矩主估计。 */
  sigmaPx: number;
  sigmaCi: [number, number];
  /** erf 最小二乘拟合 σ（交叉验证）。 */
  fitSigmaPx?: number;
  /** 行 bootstrap 得到的 σ 抽样（层级池 bootstrap 使用）。 */
  sigmaSamples?: number[];
  /** 经验 MTF50（cyc/px，曲线插值）。 */
  mtf50Px: number;
  mtf50Ci: [number, number];
  /** 高斯参数化 MTF50 = 0.1325/σ（cyc/px），短边噪声下更稳。 */
  mtf50ParamPx: number;
  mtf50Um: number | null;
  mtf50UmCi: [number, number] | null;
  /** 经验 MTF 曲线。 */
  mtf: MtfPoint[];
  /** 高斯等效 MTF 曲线。 */
  mtfParam: MtfPoint[];
  /** 定向后的 ESF（细网格）。 */
  esf: EsfPoint[];
  /** 逐扫描线边心像素相位直方图（10 bin）。 */
  phaseHist: PhaseBin[];
  /** 相位覆盖 0..1（非空 bin 比例）。 */
  phaseCoverage: number;
  /** 相位扫过跨度（相位最大值−最小值，未环绕）。 */
  phaseSpan: number;
  contrast: number;
  /** ESF  erf 拟合残差（灰度 RMSE），兼作噪声/模型失配指标。 */
  fitResidual: number;
  /** 高频底噪估计（MTF 在 0.4–0.5 cyc/px 的中位值）。 */
  noiseFloor: number;
  band: Band;
  samples: number;
}

export interface ConsistencyPair {
  key: string;
  a: string;
  b: string;
  sigmaA: number;
  sigmaB: number;
  /** 差异 / 合并标准误。 */
  z: number;
  ok: boolean;
  detail: string;
}

export interface PoolResult {
  id: string;
  axis: Axis;
  condition: string;
  /** 融合来源（group ids / photo ids / track ids）。 */
  groupIds: string[];
  photoIds: string[];
  trackIds: string[];
  /** 按扫描线数加权融合后的等效 σ 与 bootstrap CI（cluster by group）。 */
  sigmaPx: number;
  sigmaCi: [number, number];
  /** 层级 bootstrap 的池 σ 抽样（组重采样＋组内抽样），供方向差联合 CI。 */
  sigmaBootSamples?: number[];
  mtf50Px: number;
  mtf50Ci: [number, number];
  mtf50Um: number | null;
  mtf50UmCi: [number, number] | null;
  mtf: MtfPoint[];
  mtfParam: MtfPoint[];
  esf: EsfPoint[];
  phaseHist: PhaseBin[];
  phaseCoverage: number;
  band: Band;
  /** 相位/响应一致性门控。 */
  consistency: { ok: boolean; maxZ: number; pairs: ConsistencyPair[]; reasons: string[] };
  /** 误差界预算与保守光学 σ / MTF50 区间。 */
  correction: {
    sigmaTargetPx: number;
    sigmaAlignPx: number;
    sigmaAperturePx: number;
    opticalSigmaRangePx: [number, number];
    mtf50OpticalRangeUm: [number, number] | null;
  };
  /** 融合后有效独立扫描线数。 */
  scanLines: number;
}

export interface Gate {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface DeltaCurvePoint {
  fUm: number;
  fPx: number;
  mtfH: number;
  mtfV: number;
  delta: number;
  /** 由 σ CI 推出的 Δ 近似 95% 带。 */
  lo: number;
  hi: number;
}

export interface Comparison {
  h: PoolResult;
  v: PoolResult;
  commonScale: boolean;
  overlapBandPx: [number, number] | null;
  overlapBandUm: [number, number] | null;
  /** H−V 的 MTF50 差（cyc/µm，正值表示 H 方向分辨更高）。 */
  deltaMtf50Um: number | null;
  deltaCi: [number, number] | null;
  deltaMtf50Px: number;
  deltaCiPx: [number, number];
  /** |Δ| / 合并标准误。 */
  z: number;
  /** Δ 相对均值的比例。 */
  relativeDelta: number;
  /** 统计上能否区分两方向。 */
  distinguishable: boolean;
  /** 相对差异是否小于工程判别阈（默认 12%）。 */
  withinPracticalThreshold: boolean;
  deltaCurve: DeltaCurvePoint[];
  gates: Gate[];
  verdict: string;
}

export interface HoldoutCheck {
  groupId: string;
  trackId: string;
  axis: Axis;
  location: string;
  /** 用同条件 fit 池预测的 σ（及 95% 区间）。 */
  predictedSigmaPx: number;
  predictedSigmaCi: [number, number];
  /** 留出边实测（多帧融合）。 */
  measuredSigmaPx: number;
  measuredSigmaCi: [number, number];
  measuredMtf50Um: number | null;
  predictedMtf50Um: number | null;
  z: number;
  passed: boolean;
  detail: string;
  /** 用于叠图的实测/预测 MTF。 */
  measuredMtf: MtfPoint[];
  predictedMtf: MtfPoint[];
}

export interface Finding {
  id: string;
  severity: 'ok' | 'warn' | 'fail';
  title: string;
  detail: string;
}

export interface AcceptanceReport {
  title: string;
  generatedAt: string;
  calibration: Calibration;
  photos: Pick<TargetPhoto, 'id' | 'name' | 'focus' | 'focusIndex' | 'width' | 'height' | 'shift'>[];
  groups: EdgeGroup[];
  measurements: Record<string, EdgeMeasurement>;
  pools: PoolResult[];
  comparison: Comparison | null;
  holdouts: HoldoutCheck[];
  /** 陷阱边分析：正确门控 vs 朴素合并。 */
  trap: {
    edgeGroupIds: string[];
    gated: { hMtf50Um: number | null; vMtf50Um: number | null; deltaUm: number | null; z: number };
    naive: { hMtf50Um: number | null; vMtf50Um: number | null; deltaUm: number | null; z: number } | null;
    message: string;
  };
  findings: Finding[];
}

export const EMPTY_CALIBRATION: Calibration = {
  micrometersPerPixel: null,
  scaleBarUm: null,
  scaleBarPx: null,
  edgeBlurBoundUm: 0.15,
  alignErrorPx: 0.25,
};

export function sizeOf(photo: TargetPhoto): Size {
  return { width: photo.width, height: photo.height };
}
