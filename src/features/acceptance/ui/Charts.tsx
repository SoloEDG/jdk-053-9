import { useMemo } from 'react';
import type { DeltaCurvePoint, EdgeMeasurement, PhaseBin } from '../model/types';
import { measureGroup } from '../lib/sfr';
import { normalCdf } from '../lib/math';
import type { TargetPhoto } from '../model/types';
import type { EdgeGroup } from '../model/types';

export const AXIS_COLOR = '#5c6b61';
export const GRID_COLOR = '#2c352f';
export const TEXT_COLOR = '#a2afa6';
export const H_COLOR = '#7fd6a8';
export const V_COLOR = '#8ab0f0';
export const TRAP_COLOR = '#f0a58e';
export const WARN_COLOR = '#e0b36a';

interface Series {
  name: string;
  color: string;
  points: { x: number; y: number }[];
  dashed?: boolean;
  width?: number;
  area?: boolean;
}

function niceTicks(min: number, max: number, count = 5): number[] {
  if (!isFinite(min) || !isFinite(max) || min === max) return [min];
  const span = max - min;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const norm = step0 / mag;
  const step = (norm >= 5 ? 5 : norm >= 2 ? 2 : 1) * mag;
  const start = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 1e-6; v += step) ticks.push(Math.round(v / step) * step);
  return ticks;
}

/** 通用折线图（SVG，自适应宽度）。 */
export function LineChart({ series, xDomain, yDomain, xLabel, yLabel, height = 190, yTicks, xTicks, referenceY }: {
  series: Series[];
  xDomain?: [number, number];
  yDomain?: [number, number];
  xLabel?: string;
  yLabel?: string;
  height?: number;
  yTicks?: number[];
  xTicks?: number[];
  referenceY?: number;
}) {
  const W = 560;
  const H = height;
  const pad = { l: 46, r: 14, t: 12, b: 30 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const usable = series.filter(s => s.points.length > 0);
  if (usable.length === 0) {
    return (
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="chart">
        <text x={W / 2} y={H / 2} textAnchor="middle" fontSize={12} fill={TEXT_COLOR}>暂无可绘制的数据</text>
      </svg>
    );
  }
  const allX = usable.flatMap(s => s.points.map(p => p.x));
  const allY = usable.flatMap(s => s.points.map(p => p.y));
  const xMin = xDomain?.[0] ?? Math.min(...allX);
  const xMax = xDomain?.[1] ?? Math.max(...allX);
  const yMin = yDomain?.[0] ?? Math.min(0, ...allY);
  const yMax = yDomain?.[1] ?? Math.max(1, ...allY);
  const sx = (x: number) => pad.l + ((x - xMin) / Math.max(1e-9, xMax - xMin)) * iw;
  const sy = (y: number) => pad.t + (1 - (y - yMin) / Math.max(1e-9, yMax - yMin)) * ih;
  const xt = xTicks ?? niceTicks(xMin, xMax, 6);
  const yt = yTicks ?? niceTicks(yMin, yMax, 5);
  const path = (pts: { x: number; y: number }[]) =>
    pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={xLabel ?? 'chart'} style={{ display: 'block' }}>
      {yt.map((t, i) => (
        <g key={`y${i}`}>
          <line x1={pad.l} x2={W - pad.r} y1={sy(t)} y2={sy(t)} stroke={GRID_COLOR} strokeWidth={1} />
          <text x={pad.l - 7} y={sy(t) + 3.5} textAnchor="end" fontSize={10} fill={TEXT_COLOR} className="mono">{t.toFixed(Math.abs(t) < 1 && t !== 0 ? 2 : 0)}</text>
        </g>
      ))}
      {xt.map((t, i) => (
        <g key={`x${i}`}>
          <line x1={sx(t)} x2={sx(t)} y1={pad.t} y2={H - pad.b} stroke={GRID_COLOR} strokeWidth={1} opacity={0.6} />
          <text x={sx(t)} y={H - pad.b + 15} textAnchor="middle" fontSize={10} fill={TEXT_COLOR} className="mono">{t.toFixed(Math.abs(t) < 1 ? 2 : 0)}</text>
        </g>
      ))}
      {referenceY != null && (
        <line x1={pad.l} x2={W - pad.r} y1={sy(referenceY)} y2={sy(referenceY)} stroke={WARN_COLOR} strokeWidth={1} strokeDasharray="5 4" />
      )}
      {series.map((s, i) => (
        <g key={i}>
          {s.area && (
            <path d={`${path(s.points)} L${sx(s.points[s.points.length - 1].x)},${H - pad.b} L${sx(s.points[0].x)},${H - pad.b} Z`}
              fill={s.color} opacity={0.1} />
          )}
          <path d={path(s.points)} fill="none" stroke={s.color} strokeWidth={s.width ?? 1.8}
            strokeDasharray={s.dashed ? '5 4' : undefined} strokeLinejoin="round" />
        </g>
      ))}
      <line x1={pad.l} x2={pad.l} y1={pad.t} y2={H - pad.b} stroke={AXIS_COLOR} />
      <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke={AXIS_COLOR} />
      {xLabel && <text x={pad.l + iw / 2} y={H - 2} textAnchor="middle" fontSize={10.5} fill={TEXT_COLOR}>{xLabel}</text>}
      {yLabel && <text x={13} y={pad.t + ih / 2} textAnchor="middle" fontSize={10.5} fill={TEXT_COLOR} transform={`rotate(-90 13 ${pad.t + ih / 2})`}>{yLabel}</text>}
      <g transform={`translate(${pad.l + 6},${pad.t + 2})`}>
        {series.map((s, i) => (
          <g key={i} transform={`translate(0,${i * 15})`}>
            <line x1={0} x2={16} y1={0} y2={0} stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? '5 3' : undefined} />
            <text x={21} y={3.5} fontSize={10.5} fill="#dfe7e1">{s.name}</text>
          </g>
        ))}
      </g>
    </svg>
  );
}

/** ESF 实测曲线 + 高斯 erf 拟合叠加。 */
export function EsfChart({ measurement }: { measurement: EdgeMeasurement }) {
  const m = measurement;
  const fitPoints = useMemo(() => {
    const head = m.esf.slice(0, 4);
    const tail = m.esf.slice(-4);
    const lo = head.reduce((s, p) => s + p.v, 0) / head.length;
    const hi = tail.reduce((s, p) => s + p.v, 0) / tail.length;
    return m.esf.map(p => ({ x: p.s, y: lo + (hi - lo) * normalCdf(p.s / m.sigmaPx) }));
  }, [m]);
  return (
    <LineChart
      height={185}
      xDomain={[-6, 6]} yDomain={[-0.05, 1.05]}
      xLabel="剖面坐标 s（px，相对边拟合线）" yLabel="归一化灰度"
      yTicks={[0, 0.25, 0.5, 0.75, 1]}
      series={[
        { name: 'ESF 实测（跨扫描线中位数）', color: H_COLOR, points: m.esf.map(p => ({ x: p.s, y: p.v })), width: 2 },
        { name: `erf/高斯拟合 σ=${m.sigmaPx.toFixed(2)}px`, color: WARN_COLOR, points: fitPoints, dashed: true, width: 1.5 },
      ]}
    />
  );
}

/** MTF 经验曲线 + 高斯等效曲线，标注 MTF50。 */
export function MtfChart({ measurement, xUnit = 'px', umPerPx }: { measurement: EdgeMeasurement; xUnit?: 'px' | 'um'; umPerPx?: number | null }) {
  const scaleX = (f: number) => (xUnit === 'um' && umPerPx ? f / umPerPx : f);
  const maxX = xUnit === 'um' && umPerPx ? 0.5 / umPerPx : 0.5;
  const emp = measurement.mtf.filter(p => p.f <= 0.5).map(p => ({ x: scaleX(p.f), y: p.m }));
  const param = measurement.mtfParam.map(p => ({ x: scaleX(p.f), y: p.m }));
  const f50x = xUnit === 'um' && measurement.mtf50Um != null ? measurement.mtf50Um : measurement.mtf50Px;
  return (
    <LineChart
      height={185}
      xDomain={[0, maxX]} yDomain={[0, 1.02]}
      xLabel={xUnit === 'um' ? '空间频率（cyc/µm）' : '空间频率（cyc/px）'} yLabel="MTF"
      yTicks={[0, 0.25, 0.5, 0.75, 1]} referenceY={0.5}
      series={[
        { name: `经验 MTF（FFT）MTF50=${f50x?.toFixed(3)}${xUnit === 'um' ? ' cyc/µm' : ' cyc/px'}`, color: H_COLOR, points: emp, width: 2 },
        { name: `高斯等效 σ=${measurement.sigmaPx.toFixed(2)}px`, color: V_COLOR, points: param, dashed: true, width: 1.5 },
      ]}
    />
  );
}

/** 相位覆盖直方图。 */
export function PhaseStrip({ hist, coverage, title }: { hist: PhaseBin[]; coverage: number; title?: string }) {
  const maxCount = Math.max(1, ...hist.map(b => b.count));
  const W = 560;
  const H = 150;
  const pad = { l: 36, r: 12, t: 14, b: 26 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const bw = iw / hist.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="相位覆盖直方图">
      <text x={pad.l} y={12} fontSize={11} fill="#dfe7e1">{title ?? '逐扫描线边心像素相位分布（10 bin）'} · 覆盖 {(coverage * 100).toFixed(0)}%</text>
      <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke={AXIS_COLOR} />
      {hist.map((b, i) => {
        const h = (b.count / maxCount) * ih;
        const x = pad.l + i * bw + 2;
        return (
          <g key={i}>
            <rect x={x} y={H - pad.b - h} width={bw - 4} height={h} rx={2}
              fill={b.count > 0 ? H_COLOR : '#3a453e'} opacity={b.count > 0 ? 0.85 : 0.5} />
            <text x={x + (bw - 4) / 2} y={H - pad.b + 14} textAnchor="middle" fontSize={9.5} fill={TEXT_COLOR} className="mono">{b.phase.toFixed(1)}</text>
            {b.count > 0 && <text x={x + (bw - 4) / 2} y={H - pad.b - h - 3} textAnchor="middle" fontSize={9} fill={TEXT_COLOR} className="mono">{b.count}</text>}
          </g>
        );
      })}
      <text x={pad.l + iw / 2} y={H - 1} textAnchor="middle" fontSize={10} fill={TEXT_COLOR}>相位 φ = 边心在测量轴像素网格上的小数位置（0–1）</text>
    </svg>
  );
}

/** 两方向 ΔMTF 曲线与保守带。 */
export function DeltaChart({ curve, um = true }: { curve: DeltaCurvePoint[]; um?: boolean }) {
  const pts = curve.map(p => ({ x: um ? p.fUm : p.fPx, y: p.delta }));
  const bandLo = curve.map(p => ({ x: um ? p.fUm : p.fPx, y: p.lo }));
  const bandHi = curve.map(p => ({ x: um ? p.fUm : p.fPx, y: p.hi }));
  return (
    <LineChart
      height={190}
      xLabel={um ? '空间频率（cyc/µm）' : '空间频率（cyc/px）'} yLabel="ΔMTF (H−V)"
      referenceY={0}
      series={[
        { name: '不确定带上沿', color: V_COLOR, points: bandHi, dashed: true, width: 1 },
        { name: '不确定带下沿', color: V_COLOR, points: bandLo, dashed: true, width: 1 },
        { name: 'ΔMTF 实测（H−V）', color: WARN_COLOR, points: pts, width: 2.2 },
      ]}
    />
  );
}

/** 空间范围取舍扫描：对同一条边用不同剖面半宽 R 重测 σ/MTF50。 */
export function RadiusTradeoff({ group, photo }: { group: EdgeGroup; photo: TargetPhoto }) {
  const radii = [6, 8, 10, 12, 14];
  const sweep = useMemo(() => radii.map(r => {
    const m = measureGroup(group, photo, { radius: r, bootstraps: 0, seed: 7 });
    return { r, sigma: m.sigmaPx, f50: m.mtf50Px, hi: m.band.px[1] };
  }), [group, photo]);
  return (
    <div>
      <LineChart
        height={170}
        xDomain={[6, 14]} yDomain={[0.6, 1.6]}
        xTicks={radii}
        xLabel="剖面半宽 R（px）：使用的空间范围" yLabel="σ（px）"
        series={[{ name: 'σ(R) 鲁棒矩', color: H_COLOR, points: sweep.map(s => ({ x: s.r, y: s.sigma })), width: 2 }]}
      />
      <table className="tradeoff-table mono">
        <thead><tr><th>R px</th><th>σ px</th><th>MTF50 cyc/px</th><th>可靠高频端</th></tr></thead>
        <tbody>
          {sweep.map(s => (
            <tr key={s.r} className={Math.abs(s.r - 10) < 0.01 ? 'current' : ''}>
              <td>{s.r}</td><td>{s.sigma.toFixed(3)}</td><td>{s.f50.toFixed(4)}</td><td>{s.hi.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="chart-note">R 太小会截掉 ESF 尾部、放大差分噪声；R 太大可能纳入邻近边/照明梯度与局部离焦。当前分析使用 R=10px，可在左侧调整后全量重算。</p>
    </div>
  );
}
