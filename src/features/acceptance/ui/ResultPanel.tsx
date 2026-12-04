import { useMemo } from 'react';
import { CheckCircle2, XCircle, AlertTriangle, Download, FileJson, ShieldCheck, FlaskConical } from 'lucide-react';
import type { AcceptanceApi } from '../model/useAcceptance';
import { downloadText, reportToMarkdown } from '../lib/reportExport';
import { DeltaChart, H_COLOR, V_COLOR, TRAP_COLOR, WARN_COLOR } from './Charts';
import type { PoolResult } from '../model/types';

export function ResultPanel({ api }: { api: AcceptanceApi }) {
  const { report } = api;
  const trapAllIn = useMemo(() => {
    const trap = api.groups.filter(g => g.role === 'nearby-long');
    return trap.length > 0 && trap.every(g => g.included);
  }, [api.groups]);

  if (!report) {
    return (
      <aside className="acc-results">
        <section className="acc-section">
          <h2 className="acc-section-title"><ShieldCheck size={15} /> 验收结果</h2>
          <p className="acc-hint">载入标版示例或导入照片并选择边组后，这里会给出双方向 MTF50、方向差置信区间、可比频段、门控、留出验证与最终报告。</p>
        </section>
      </aside>
    );
  }

  const c = report.comparison;
  const finalFinding = report.findings.find(f => f.id === 'final');
  const severityIcon = (s: string) => s === 'ok'
    ? <CheckCircle2 size={15} color={H_COLOR} />
    : s === 'warn' ? <AlertTriangle size={15} color={WARN_COLOR} />
      : <XCircle size={15} color={TRAP_COLOR} />;

  return (
    <aside className="acc-results" aria-label="验收结果">
      <div className={`acc-verdict-banner severity-${finalFinding?.severity ?? 'warn'}`}>
        <div className="acc-verdict-title">{severityIcon(finalFinding?.severity ?? 'warn')}
          <span>{finalFinding?.title ?? '等待分析'}</span>
        </div>
        <p>{finalFinding?.detail}</p>
        <div className="acc-export-row">
          <button type="button" className="outlined acc-export-btn" onClick={() => downloadText('acceptance-report.md', reportToMarkdown(report), 'text/markdown')}>
            <Download size={14} /> 导出 Markdown 报告
          </button>
          <button type="button" className="outlined acc-export-btn" onClick={() => downloadText('acceptance-results.json', JSON.stringify(report, null, 2), 'application/json')}>
            <FileJson size={14} /> 导出 JSON
          </button>
        </div>
      </div>

      {c && (
        <section className="acc-section">
          <h2 className="acc-section-title">两方向方向差（共同尺度）</h2>
          <div className="acc-dir-cards">
            <DirCard axis="H" color={H_COLOR} pool={c.h} />
            <DirCard axis="V" color={V_COLOR} pool={c.v} />
          </div>
          <div className="acc-delta-line">
            <span>ΔMTF50 (H−V)</span>
            <strong className="mono" style={{ color: c.distinguishable && !c.withinPracticalThreshold ? H_COLOR : WARN_COLOR }}>
              {c.deltaMtf50Um != null
                ? `${c.deltaMtf50Um >= 0 ? '+' : ''}${c.deltaMtf50Um.toFixed(3)} cyc/µm`
                : `${c.deltaMtf50Px >= 0 ? '+' : ''}${c.deltaMtf50Px.toFixed(4)} cyc/px`}
            </strong>
          </div>
          <p className="acc-hint mono">
            95% 层级 bootstrap CI：{c.deltaCi ? `[${c.deltaCi[0].toFixed(3)}, ${c.deltaCi[1].toFixed(3)}] cyc/µm` : `[${c.deltaCiPx[0].toFixed(4)}, ${c.deltaCiPx[1].toFixed(4)}] cyc/px`}
            {' · '}z={c.z.toFixed(1)} · 相对差 {(c.relativeDelta * 100).toFixed(1)}%（判别阈 12%）
          </p>
          <p className="acc-verdict-text">{c.verdict}</p>
          <div className="acc-delta-chart">
            <DeltaChart curve={c.deltaCurve} um={!!c.commonScale} />
          </div>
          <ul className="acc-gates">
            {c.gates.map(g => (
              <li key={g.id} className={g.ok ? 'gate-ok' : 'gate-fail'} title={g.detail}>
                {g.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                <span className="gate-label">{g.label}</span>
                <span className="gate-detail">{g.detail}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="acc-section">
        <h2 className="acc-section-title"><ShieldCheck size={15} /> 留出同条件边验证</h2>
        {report.holdouts.length === 0 && <p className="acc-hint">未配置留出边。</p>}
        {report.holdouts.map(h => (
          <div key={h.trackId} className={`acc-holdout${h.passed ? ' pass' : ' fail'}`}>
            <div className="acc-holdout-head">
              {h.passed ? <CheckCircle2 size={15} color={H_COLOR} /> : <XCircle size={15} color={TRAP_COLOR} />}
              <strong className="mono">{h.trackId} · {h.axis} 向</strong>
              <span className="acc-holdout-loc">{h.location}</span>
              <span className="mono acc-holdout-z">z={h.z.toFixed(1)}</span>
            </div>
            <p className="acc-hint">{h.detail}</p>
          </div>
        ))}
      </section>

      <section className="acc-section">
        <h2 className="acc-section-title"><AlertTriangle size={15} color={TRAP_COLOR} /> 陷阱对照：附近较长边</h2>
        <p className="acc-hint">{report.trap.message}</p>
        <table className="acc-trap-table">
          <thead><tr><th>方案</th><th>H MTF50</th><th>V MTF50</th><th>Δ</th><th>z</th></tr></thead>
          <tbody>
            <tr><td>门控（角落短边）</td>
              <td className="mono">{report.trap.gated.hMtf50Um?.toFixed(3) ?? '—'}</td>
              <td className="mono">{report.trap.gated.vMtf50Um?.toFixed(3) ?? '—'}</td>
              <td className="mono">{report.trap.gated.deltaUm?.toFixed(3) ?? '—'}</td>
              <td className="mono">{report.trap.gated.z.toFixed(1)}</td></tr>
            {report.trap.naive && (
              <tr className="naive"><td>朴素并入长边</td>
                <td className="mono">{report.trap.naive.hMtf50Um?.toFixed(3) ?? '—'}</td>
                <td className="mono">{report.trap.naive.vMtf50Um?.toFixed(3) ?? '—'}</td>
                <td className="mono">{report.trap.naive.deltaUm?.toFixed(3) ?? '—'}</td>
                <td className="mono">{report.trap.naive.z.toFixed(1)}</td></tr>
            )}
          </tbody>
        </table>
        <button type="button" className={`outlined acc-full-btn${trapAllIn ? ' pressed' : ''}`} onClick={api.toggleTrapInclusion}>
          {trapAllIn ? '✓ 陷阱长边已并入主比较（点击移出门控）' : '把附近长边并入主比较，复现离焦伪装'}
        </button>
      </section>

      <section className="acc-section">
        <h2 className="acc-section-title"><FlaskConical size={15} /> 边组与测量（点击查看证据）</h2>
        <GroupList api={api} />
      </section>

      <section className="acc-section">
        <h2 className="acc-section-title">证据结论清单</h2>
        <ul className="acc-findings">
          {report.findings.map(f => (
            <li key={f.id} className={`finding-${f.severity}`}>
              {severityIcon(f.severity)}
              <div><strong>{f.title}</strong><p>{f.detail}</p></div>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
}

function DirCard({ axis, color, pool }: { axis: 'H' | 'V'; color: string; pool: PoolResult }) {
  return (
    <div className="acc-dir-card" style={{ borderColor: `${color}55` }}>
      <div className="acc-dir-head"><span className="acc-axis-badge" style={{ background: `${color}22`, color, borderColor: `${color}66` }}>{axis} 向剖面</span></div>
      <div className="acc-dir-mtf mono">{pool.mtf50Um != null ? pool.mtf50Um.toFixed(3) : pool.mtf50Px.toFixed(3)}
        <small>{pool.mtf50Um != null ? ' cyc/µm' : ' cyc/px'}</small></div>
      <div className="acc-dir-sigma mono">σ={pool.sigmaPx.toFixed(2)}px · CI [{pool.sigmaCi[0].toFixed(2)}, {pool.sigmaCi[1].toFixed(2)}]</div>
      <div className="acc-dir-band mono">频段 {pool.band.px[0].toFixed(2)}–{pool.band.px[1].toFixed(2)} cyc/px · 相位 {(pool.phaseCoverage * 100).toFixed(0)}%</div>
    </div>
  );
}

function GroupList({ api }: { api: AcceptanceApi }) {
  const { report, groups, selectedGroupId, setSelectedGroupId, toggleGroup, setGroupAxis } = api;
  if (!report) return null;
  const sorted = [...groups].sort((a, b) => {
    const ax = a.axis.localeCompare(b.axis);
    if (ax !== 0) return ax;
    return a.id.localeCompare(b.id, undefined, { numeric: true });
  });
  return (
    <ul className="acc-group-list">
      {sorted.map(g => {
        const m = report.measurements[g.id];
        const color = g.role === 'nearby-long' ? TRAP_COLOR : g.axis === 'H' ? H_COLOR : V_COLOR;
        const selected = g.id === selectedGroupId;
        return (
          <li key={g.id} className={`acc-group-row${selected ? ' selected' : ''}${g.included ? '' : ' excluded'}`}>
            <button type="button" className="acc-group-select" onClick={() => setSelectedGroupId(g.id)}>
              <span className="acc-group-dot" style={{ background: color }} />
              <span className="acc-group-main">
                <span className="acc-group-id mono">{g.id}</span>
                <span className="acc-group-loc-line">{g.location} · {g.photoId}</span>
              </span>
              <span className="acc-group-metric mono">{m ? `${m.mtf50Px.toFixed(3)}` : '—'}</span>
            </button>
            <span className="acc-group-actions">
              <button type="button" className="acc-axis-toggle mono" title="切换剖面方向"
                style={{ color }} onClick={() => setGroupAxis(g.id, g.axis === 'H' ? 'V' : 'H')}>{g.axis}</button>
              <button type="button" className={`acc-include-toggle${g.included ? ' on' : ''}`}
                title={g.included ? '移出方向估计' : '纳入方向估计'}
                aria-pressed={g.included} onClick={() => toggleGroup(g.id)}>
                {g.included ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
              </button>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
