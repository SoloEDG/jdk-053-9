/**
 * 离线验收分析：读取 public/acceptance/target-manifest.json 与 PNG，
 * 用应用内同一套 TS 引擎（src/features/acceptance）运行完整流程，
 * 产出 reports/acceptance-results.json 与 reports/acceptance-report.md。
 *
 * 运行：node_modules/.bin/tsx scripts/run-acceptance.ts
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from './png';
import { runAcceptance } from '../src/features/acceptance/lib/analysis';
import type { AcceptanceReport, EdgeGroup, TargetPhoto } from '../src/features/acceptance/model/types';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const DATA_DIR = join(ROOT, 'public', 'acceptance');
const REPORT_DIR = join(ROOT, 'reports');
mkdirSync(REPORT_DIR, { recursive: true });

const manifest = JSON.parse(readFileSync(join(DATA_DIR, 'target-manifest.json'), 'utf8')) as {
  calibration: { micrometersPerPixel: number; scaleBarUm: number; scaleBarPx: number; edgeBlurBoundUm: number; alignErrorPx: number };
  photos: { id: string; file: string; name: string; focus: string; focusIndex: number; width: number; height: number; shift: { x: number; y: number } }[];
  edges: EdgeGroup[];
};

const photos: TargetPhoto[] = manifest.photos.map(p => {
  const png = decodePng(readFileSync(join(DATA_DIR, p.file)));
  if (png.width !== p.width || png.height !== p.height) throw Error(`${p.file} 尺寸与 manifest 不符`);
  const gray = new Float32Array(p.width * p.height);
  if (png.channels === 4) {
    for (let i = 0; i < gray.length; i++) {
      const r = png.data[i * 4], g = png.data[i * 4 + 1], b = png.data[i * 4 + 2];
      gray[i] = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    }
  } else {
    for (let i = 0; i < gray.length; i++) gray[i] = png.data[i * 3] / 255;
  }
  return { id: p.id, name: p.name, focus: p.focus, focusIndex: p.focusIndex, width: p.width, height: p.height, gray, shift: p.shift };
});

const calibration = {
  micrometersPerPixel: manifest.calibration.micrometersPerPixel,
  scaleBarUm: manifest.calibration.scaleBarUm,
  scaleBarPx: manifest.calibration.scaleBarPx,
  edgeBlurBoundUm: manifest.calibration.edgeBlurBoundUm,
  alignErrorPx: manifest.calibration.alignErrorPx,
};

const report: AcceptanceReport = runAcceptance(photos, manifest.edges, calibration, {
  groupBootstraps: 100,
  poolBootstraps: 200,
});

writeFileSync(join(REPORT_DIR, 'acceptance-results.json'), JSON.stringify(report, null, 2));

// ---------------- Markdown 报告 ----------------
const md: string[] = [];
const line = (s = '') => md.push(s);
line(`# ${report.title}`);
line();
line(`- 生成时间：${report.generatedAt}`);
line(`- 数据：\`public/acceptance/edge-target-1..5.png\` + \`target-manifest.json\`（合成带实长斜边标版，可复现：\`tsx scripts/generate-target.ts\`）`);
line(`- 分析引擎：\`src/features/acceptance/lib\`（ESF→LSF→FFT-MTF + 扫描线/bootstrap 置信区间 + 簇 bootstrap 融合），应用内与本脚本同一实现`);
line();
line('## 1. 标定与误差界');
line();
line('| 项目 | 取值 |');
line('| --- | --- |');
line(`| 共同空间尺度 | ${calibration.micrometersPerPixel} µm/px（标尺 ${calibration.scaleBarUm} µm / ${calibration.scaleBarPx} px） |`);
line(`| 标版边缘模糊界（1σ 上界） | ${calibration.edgeBlurBoundUm} µm ≈ ${(calibration.edgeBlurBoundUm / calibration.micrometersPerPixel).toFixed(2)} px |`);
line(`| 对齐误差界（配准抖动 1σ 上界） | ${calibration.alignErrorPx} px |`);
line(`| 像素孔径方差（参考） | ${(1 / 12).toFixed(3)} px²（σ=${(1 / Math.sqrt(12)).toFixed(3)} px） |`);
line();
line('## 2. 照片（焦位 / 相位互补）');
line();
line('| ID | 文件 | 焦位标签 | 亚像素平移 (px) |');
line('| --- | --- | --- | --- |');
for (const p of report.photos) line(`| ${p.id} | ${p.name} | ${p.focus} | (${p.shift?.x ?? 0}, ${p.shift?.y ?? 0}) |`);
line();
line('## 3. 单组边测量（全部 26 条登记边记录）');
line();
line('| 组 | 方向 | 照片 | 位置/角色 | 边长 px | 边长 µm | σ px [95% CI] | MTF50 经验 cyc/px | MTF50 cyc/µm | 相位覆盖 | 可靠带 cyc/px |');
line('| --- | --- | --- | --- | ---: | ---: | --- | ---: | ---: | ---: | --- |');
for (const g of report.groups) {
  const m = report.measurements[g.id];
  if (!m) { line(`| ${g.id} | ${g.axis} | ${g.photoId} | ${g.location}（${g.role}） | ${Math.hypot(g.b.x - g.a.x, g.b.y - g.a.y).toFixed(0)} | — | 测量失败 | | | | |`); continue; }
  line(`| ${g.id} | ${g.axis} | ${g.photoId} | ${g.location}·${g.role}${g.included ? '·纳入' : ''} | ${m.lengthPx.toFixed(0)} | ${m.lengthUm?.toFixed(1) ?? '—'} | ${m.sigmaPx.toFixed(2)} [${m.sigmaCi[0].toFixed(2)}, ${m.sigmaCi[1].toFixed(2)}] | ${m.mtf50Px.toFixed(4)} | ${m.mtf50Um?.toFixed(3) ?? '—'} | ${(m.phaseCoverage * 100).toFixed(0)}% | ${m.band.px[0].toFixed(2)}–${m.band.px[1].toFixed(2)} |`);
}
line();
line('## 4. 方向池融合与一致性门控（当前纳入集）');
line();
for (const p of report.pools) {
  if (p.id !== 'pool-H' && p.id !== 'pool-V') continue;
  line(`### ${p.axis} 向池 ${p.id}`);
  line();
  line(`- 成员：${p.groupIds.length} 个边组 / ${p.photoIds.length} 张照片 / ${p.trackIds.length} 条物理边轨；融合扫描线 ${p.scanLines}。`);
  line(`- 融合 σ=${p.sigmaPx.toFixed(3)} px（支撑窗鲁棒矩主估计，erf 拟合残差 ${p.groupIds.length} 组加权），层级 bootstrap 95% CI [${p.sigmaCi[0].toFixed(3)}, ${p.sigmaCi[1].toFixed(3)}]；高斯等效 MTF50=${p.mtf50Px.toFixed(4)} cyc/px = ${p.mtf50Um?.toFixed(3) ?? '—'} cyc/µm，CI [${p.mtf50UmCi?.[0].toFixed(3) ?? '—'}, ${p.mtf50UmCi?.[1].toFixed(3) ?? '—'}]。`);
  line(`- 可靠频段 ${p.band.px[0].toFixed(2)}–${p.band.px[1].toFixed(2)} cyc/px${p.band.um ? `（${p.band.um[0].toFixed(3)}–${p.band.um[1].toFixed(3)} cyc/µm）` : ''}；融合相位覆盖 ${(p.phaseCoverage * 100).toFixed(0)}%。`);
  line(`- 误差界预算后保守光学 σ 区间 [${p.correction.opticalSigmaRangePx[0].toFixed(2)}, ${p.correction.opticalSigmaRangePx[1].toFixed(2)}] px；对应光学 MTF50 区间 ${p.correction.mtf50OpticalRangeUm?.[0].toFixed(3) ?? '—'}–${p.correction.mtf50OpticalRangeUm?.[1].toFixed(3) ?? '—'} cyc/µm。`);
  line(`- 一致性：${p.consistency.ok ? '通过' : '不通过'}（最大配对 z=${p.consistency.maxZ.toFixed(1)}，阈值 2）。`);
  for (const reason of p.consistency.reasons.slice(0, 6)) line(`  - ⚠ ${reason}`);
  line();
}

line('## 5. 两方向比较（共同空间尺度 + 重叠可比频段）');
line();
const c = report.comparison;
if (c) {
  line(`- 共同尺度：${c.commonScale ? '是（同一 µm/px）' : '否'}`);
  line(`- 重叠可比频段：${c.overlapBandPx ? `${c.overlapBandPx[0].toFixed(2)}–${c.overlapBandPx[1].toFixed(2)} cyc/px` : '无'}${c.overlapBandUm ? ` = ${c.overlapBandUm[0].toFixed(3)}–${c.overlapBandUm[1].toFixed(3)} cyc/µm` : ''}`);
  line(`- MTF50：H=${c.h.mtf50Um?.toFixed(3)} cyc/µm（σ ${c.h.sigmaPx.toFixed(2)}px），V=${c.v.mtf50Um?.toFixed(3)} cyc/µm（σ ${c.v.sigmaPx.toFixed(2)}px）。`);
  line(`- 方向差 Δ(H−V)=${c.deltaMtf50Um != null ? `${c.deltaMtf50Um >= 0 ? '+' : ''}${c.deltaMtf50Um.toFixed(3)} cyc/µm` : `${c.deltaMtf50Px.toFixed(4)} cyc/px`}，95% CI ${c.deltaCi ? `[${c.deltaCi[0].toFixed(3)}, ${c.deltaCi[1].toFixed(3)}] cyc/µm` : `[${c.deltaCiPx[0].toFixed(4)}, ${c.deltaCiPx[1].toFixed(4)}] cyc/px`}；z=${c.z.toFixed(2)}，相对差 ${(c.relativeDelta * 100).toFixed(1)}%，工程判别阈 12%。`);
  line(`- 统计可区分：${c.distinguishable ? '是' : '否'}；落入工程等价带：${c.withinPracticalThreshold ? '是' : '否'}。`);
  line();
  line('| 门控 | 结果 | 证据 |');
  line('| --- | --- | --- |');
  for (const g of c.gates) line(`| ${g.label} | ${g.ok ? '✅ 通过' : '❌ 未过'} | ${g.detail} |`);
  line();
  line(`**判定**：${c.verdict}`);
  line();
  line('### 重叠频段 ΔMTF 抽样');
  line();
  line('| f (cyc/µm) | MTF H | MTF V | Δ(H−V) | 保守 Δ 带 |');
  line('| ---: | ---: | ---: | ---: | --- |');
  for (const p of c.deltaCurve.filter((_, i) => i % 2 === 0)) {
    line(`| ${p.fUm.toFixed(3)} | ${p.mtfH.toFixed(3)} | ${p.mtfV.toFixed(3)} | ${p.delta >= 0 ? '+' : ''}${p.delta.toFixed(3)} | [${p.lo.toFixed(3)}, ${p.hi.toFixed(3)}] |`);
  }
  line();
}

line('## 6. 互补数据的同一局部光学响应验证');
line();
for (const p of report.pools) {
  if (p.id !== 'pool-H' && p.id !== 'pool-V') continue;
  const compPairs = p.consistency.pairs.filter(x => x.key.includes('comp-'));
  line(`**${p.axis} 向跨照片互补对（同一边轨不同照片）**`);
  for (const pair of compPairs) line(`- ${pair.detail} → ${pair.ok ? '一致' : '不一致'}`);
  line();
}

line('## 7. 陷阱对照：附近较长边的局部离焦');
line();
line(`- 登记陷阱边：${report.trap.edgeGroupIds.join(', ')}`);
line(`- ${report.trap.message}`);
line();
line('| 方案 | H MTF50 cyc/µm | V MTF50 cyc/µm | Δ cyc/µm | z |');
line('| --- | ---: | ---: | ---: | ---: |');
const tg = report.trap.gated, tn = report.trap.naive;
line(`| 门控（仅角落同响应短边） | ${tg.hMtf50Um?.toFixed(3) ?? '—'} | ${tg.vMtf50Um?.toFixed(3) ?? '—'} | ${tg.deltaUm?.toFixed(3) ?? '—'} | ${tg.z.toFixed(1)} |`);
if (tn) line(`| 朴素并入附近长边 | ${tn.hMtf50Um?.toFixed(3) ?? '—'} | ${tn.vMtf50Um?.toFixed(3) ?? '—'} | ${tn.deltaUm?.toFixed(3) ?? '—'} | ${tn.z.toFixed(1)} |`);
line();

line('## 8. 留出同条件边验证预测');
line();
line('| 留出轨道 | 方向 | 位置 | 预测 σ px [CI] | 实测 σ px [CI] | z | 结果 |');
line('| --- | --- | --- | --- | --- | ---: | --- |');
for (const h of report.holdouts) {
  line(`| ${h.trackId} | ${h.axis} | ${h.location} | ${h.predictedSigmaPx.toFixed(2)} [${h.predictedSigmaCi[0].toFixed(2)},${h.predictedSigmaCi[1].toFixed(2)}] | ${h.measuredSigmaPx.toFixed(2)} [${h.measuredSigmaCi[0].toFixed(2)},${h.measuredSigmaCi[1].toFixed(2)}] | ${h.z.toFixed(1)} | ${h.passed ? '✅ 通过' : '❌ 未过'} |`);
}
for (const h of report.holdouts) line(`- ${h.detail}`);
line();

line('## 9. 验收结论（证据摘要）');
line();
for (const f of report.findings) {
  const icon = f.severity === 'ok' ? '✅' : f.severity === 'warn' ? '⚠️' : '❌';
  line(`### ${icon} ${f.title}`);
  line();
  line(f.detail);
  line();
}

line('---');
line('本报告由 `scripts/run-acceptance.ts` 调用应用同源引擎自动生成；`reports/acceptance-results.json` 含全部 ESF/MTF/相位曲线与 bootstrap 分布，可在应用「分辨验收」工作台点击任意边组查看相位与空间范围取舍证据。');

writeFileSync(join(REPORT_DIR, 'acceptance-report.md'), md.join('\n'));

// 控制台摘要
console.log('=== Acceptance summary ===');
console.log('groups measured:', Object.keys(report.measurements).length, '/', report.groups.length);
if (c) {
  console.log('H pool σ=', c.h.sigmaPx.toFixed(3), 'f50=', c.h.mtf50Px.toFixed(4), 'band', c.h.band.px);
  console.log('V pool σ=', c.v.sigmaPx.toFixed(3), 'f50=', c.v.mtf50Px.toFixed(4), 'band', c.v.band.px);
  console.log('Δpx=', c.deltaMtf50Px.toFixed(4), 'CI', c.deltaCiPx.map(x => x.toFixed(4)), 'z=', c.z.toFixed(2), 'rel=', (c.relativeDelta * 100).toFixed(1) + '%', 'distinguishable=', c.distinguishable);
  console.log('overlap', c.overlapBandPx);
  console.log('gates:', c.gates.map(g => `${g.label}=${g.ok}`).join(' | '));
}
console.log('holdouts:', report.holdouts.map(h => `${h.trackId}:z=${h.z.toFixed(2)},pass=${h.passed}`).join('; '));
console.log('trap gated:', JSON.stringify(report.trap.gated));
console.log('trap naive:', JSON.stringify(report.trap.naive));
console.log('findings:', report.findings.map(f => `${f.severity}:${f.id}`).join(', '));
console.log('wrote reports/acceptance-report.md and acceptance-results.json');
