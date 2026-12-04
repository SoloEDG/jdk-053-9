/**
 * 无浏览器环境下的 UI 渲染冒烟：用真实 reports/acceptance-results.json 与解码后的
 * 标版像素构造 mock api，renderToString 渲染全部验收面板与图表，捕获运行时渲染错误。
 * 运行：node_modules/.bin/tsx scripts/ssr-smoke.tsx
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToString } from 'react-dom/server';
import React from 'react';
import { ResultPanel } from '../src/features/acceptance/ui/ResultPanel';
import { EvidencePanel } from '../src/features/acceptance/ui/EvidencePanel';
import { SetupPanel } from '../src/features/acceptance/ui/SetupPanel';
import { PhaseStrip, DeltaChart, RadiusTradeoff } from '../src/features/acceptance/ui/Charts';
import { decodePng } from './png';
import type { AcceptanceApi } from '../src/features/acceptance/model/useAcceptance';
import type { AcceptanceReport, TargetPhoto } from '../src/features/acceptance/model/types';

const HERE = import.meta.dirname;
const ROOT = join(HERE, '..');
const DATA = join(ROOT, 'public', 'acceptance');
const report = JSON.parse(readFileSync(join(ROOT, 'reports', 'acceptance-results.json'), 'utf8')) as AcceptanceReport;

const photos: TargetPhoto[] = report.photos.map(p => {
  const png = decodePng(readFileSync(join(DATA, `${p.id.replace('tgt-', 'edge-target-').replace('p1', '1').replace('p2', '2').replace('p3', '3').replace('p4', '4').replace('p5', '5')}.png`)));
  // 文件名映射修正（manifest 中含 file 字段更可靠，这里用 report.photos 无 file；按序读取）
  return { id: p.id, name: p.name, focus: p.focus, focusIndex: p.focusIndex, width: p.width, height: p.height, gray: new Float32Array(p.width * p.height), shift: p.shift };
});
// 按顺序正确解码 5 张图
const files = ['edge-target-1.png', 'edge-target-2.png', 'edge-target-3.png', 'edge-target-4.png', 'edge-target-5.png'];
photos.forEach((p, i) => {
  const png = decodePng(readFileSync(join(DATA, files[i])));
  const gray = new Float32Array(p.width * p.height);
  for (let k = 0; k < gray.length; k++) gray[k] = (0.299 * png.data[k * 4] + 0.587 * png.data[k * 4 + 1] + 0.114 * png.data[k * 4 + 2]) / 255;
  p.gray = gray;
});

const noop = () => {};
const mockApi = {
  report,
  groups: report.groups,
  calibration: report.calibration,
  photos,
  activePhoto: photos[0],
  activePhotoId: photos[0].id,
  selectedGroupId: 'CH1-tgt-p1',
  radius: 10,
  showCandidates: true,
  scaleLengthUm: 100,
  candidates: {},
  error: null,
  loadingDemo: false,
  importing: false,
  setCalibration: noop, updateCalibration: noop,
  setActivePhotoId: noop, setSelectedGroupId: noop, setRadius: noop, setShowCandidates: noop,
  setScaleLengthUm: noop, loadDemo: async () => {}, importFiles: async () => {}, measureScaleBar: noop,
  toggleGroup: noop, setGroupAxis: noop, removeGroup: noop, addDetectedEdge: noop, addManualSegment: noop, toggleTrapInclusion: noop,
} as unknown as AcceptanceApi;

let failures = 0;
function render(name: string, element: React.ReactElement) {
  try {
    const html = renderToString(element);
    console.log(`OK  ${name} — ${html.length} chars`);
    return html;
  } catch (e) {
    failures++;
    console.error(`FAIL ${name}:`, (e as Error).stack);
    return '';
  }
}

// 1) 三个面板在空/数据状态下均可渲染（AcceptanceView 的 hook 装配由 tsc + vite build 保证）
// 2) 带真实报告的三个面板
const setupHtml = render('SetupPanel(data)', React.createElement(SetupPanel, { api: mockApi, tool: 'select', setTool: noop }));
const resultHtml = render('ResultPanel(report)', React.createElement(ResultPanel, { api: mockApi }));
const evidenceHtml = render('EvidencePanel(CH1)', React.createElement(EvidencePanel, { api: mockApi }));

for (const [name, html, needles] of [
  ['SetupPanel', setupHtml, ['共同空间尺度', '边缘模糊界', '标尺实长']],
  ['ResultPanel', resultHtml, ['两方向方向差', '留出同条件边验证', '陷阱对照', '验收报告', 'CH1-tgt-p1', '导出 Markdown']],
  ['EvidencePanel', evidenceHtml, ['ESF / MTF 证据', 'CH1-tgt-p1', '相位互补', '空间范围取舍']],
] as const) {
  for (const n of needles) if (!html.includes(n)) { console.error(`  ${name} missing: ${n}`); failures++; }
}

// 3) 关键数字/ID 出现在渲染输出中（期望值取自当前报告，避免与引擎迭代脱节）
const c = report.comparison;
const needles = [
  c ? c.h.mtf50Um!.toFixed(3) : '0',
  c ? c.v.mtf50Um!.toFixed(3) : '0',
  c ? c.deltaMtf50Um!.toFixed(3) : '0',
  'CH3', 'NV1-tgt-p4',
];
for (const n of needles) {
  if (!resultHtml.includes(n) && !evidenceHtml.includes(n)) { console.error('  result missing number/id:', n); failures++; }
}

// 4) 直接渲染其余图表/证据组件（含 R 扫描对 5 个半径重测）
const ch1 = report.groups.find(g => g.id === 'CH1-tgt-p1')!;
const ch1Photo = photos[0];
render('PhaseStrip', React.createElement(PhaseStrip, { hist: report.measurements['CH1-tgt-p1'].phaseHist, coverage: 1 }));
render('DeltaChart', React.createElement(DeltaChart, { curve: c?.deltaCurve ?? [], um: true }));
const radiusHtml = render('RadiusTradeoff', React.createElement(RadiusTradeoff, { group: ch1, photo: ch1Photo }));
if (!radiusHtml.includes('σ(R)') && !radiusHtml.includes('剖面半宽')) { console.error('  RadiusTradeoff missing copy'); failures++; }

console.log(failures === 0 ? '\nSSR SMOKE PASSED' : `\nSSR SMOKE FAILED (${failures})`);
process.exit(failures === 0 ? 0 : 1);
