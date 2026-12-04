import type { AcceptanceReport } from '../model/types';

/** 应用内导出用的精简 Markdown 验收报告（详细版由 scripts/run-acceptance.ts 生成）。 */
export function reportToMarkdown(r: AcceptanceReport): string {
  const L: string[] = [];
  L.push(`# ${r.title}`, '');
  L.push(`生成时间：${r.generatedAt}`, '');
  const c = r.calibration;
  L.push(`- 尺度：${c.micrometersPerPixel != null ? `${c.micrometersPerPixel} µm/px` : '未标定实长'}${c.scaleBarUm && c.scaleBarPx ? `（标尺 ${c.scaleBarUm}µm/${c.scaleBarPx}px）` : ''}`);
  L.push(`- 标版边缘模糊界：${c.edgeBlurBoundUm} µm；对齐误差界：${c.alignErrorPx} px`, '');
  if (r.comparison) {
    const c0 = r.comparison;
    L.push('## 两方向比较', '');
    L.push(`- H MTF50：${c0.h.mtf50Um?.toFixed(3) ?? c0.h.mtf50Px.toFixed(4)} ${c0.h.mtf50Um != null ? 'cyc/µm' : 'cyc/px'}（σ ${c0.h.sigmaPx.toFixed(2)}px）`);
    L.push(`- V MTF50：${c0.v.mtf50Um?.toFixed(3) ?? c0.v.mtf50Px.toFixed(4)} ${c0.v.mtf50Um != null ? 'cyc/µm' : 'cyc/px'}（σ ${c0.v.sigmaPx.toFixed(2)}px）`);
    L.push(`- Δ(H−V)=${c0.deltaMtf50Um != null ? `${c0.deltaMtf50Um.toFixed(3)} cyc/µm` : `${c0.deltaMtf50Px.toFixed(4)} cyc/px`}，95% CI ${c0.deltaCi ? `[${c0.deltaCi[0].toFixed(3)}, ${c0.deltaCi[1].toFixed(3)}] cyc/µm` : `[${c0.deltaCiPx[0].toFixed(4)}, ${c0.deltaCiPx[1].toFixed(4)}] cyc/px`}，z=${c0.z.toFixed(2)}，相对差 ${(c0.relativeDelta * 100).toFixed(1)}%`);
    L.push(`- 重叠可比频段：${c0.overlapBandUm ? `${c0.overlapBandUm[0].toFixed(3)}–${c0.overlapBandUm[1].toFixed(3)} cyc/µm` : c0.overlapBandPx ? `${c0.overlapBandPx[0]}–${c0.overlapBandPx[1]} cyc/px` : '无'}`);
    L.push('');
    L.push('| 门控 | 结果 | 证据 |', '| --- | --- | --- |');
    for (const g of c0.gates) L.push(`| ${g.label} | ${g.ok ? '通过' : '未过'} | ${g.detail.replace(/\|/g, '/')} |`);
    L.push('', `**判定**：${c0.verdict}`, '');
  }
  if (r.holdouts.length) {
    L.push('## 留出验证', '');
    for (const h of r.holdouts) L.push(`- ${h.trackId}（${h.axis}，${h.location}）：预测 σ=${h.predictedSigmaPx.toFixed(2)}px，实测 ${h.measuredSigmaPx.toFixed(2)}px，z=${h.z.toFixed(1)} → ${h.passed ? '通过' : '未通过'}。${h.detail}`);
    L.push('');
  }
  L.push('## 陷阱对照', '');
  L.push(r.trap.message, '');
  L.push('## 结论', '');
  for (const f of r.findings) L.push(`- [${f.severity}] **${f.title}**：${f.detail}`);
  L.push('', '由「焦栈 · 分辨验收」工作台基于同源 SFR 引擎生成。');
  return L.join('\n');
}

export function downloadText(filename: string, text: string, mime = 'text/plain') {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
