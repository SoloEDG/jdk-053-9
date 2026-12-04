import { useMemo, useState } from 'react';
import { Activity, BarChart3, Ruler } from 'lucide-react';
import type { AcceptanceApi } from '../model/useAcceptance';
import type { EdgeGroup } from '../model/types';
import { EsfChart, MtfChart, PhaseStrip, RadiusTradeoff, DeltaChart } from './Charts';

type Tab = 'curve' | 'phase' | 'range';

function Chip({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <span className="acc-chip">
      <span className="acc-chip-label">{label}</span>
      <span className="acc-chip-value mono" style={tone ? { color: tone } : undefined}>{value}</span>
    </span>
  );
}

export function EvidencePanel({ api }: { api: AcceptanceApi }) {
  const [tab, setTab] = useState<Tab>('curve');
  const [unit, setUnit] = useState<'px' | 'um'>('um');
  const { report, selectedGroupId, groups, photos, calibration } = api;
  const group = groups.find(g => g.id === selectedGroupId) ?? null;
  const measurement = group && report ? report.measurements[group.id] : undefined;
  const photo = group ? photos.find(p => p.id === group.photoId) ?? null : null;
  const umPerPx = calibration.micrometersPerPixel;
  const effectiveUnit = umPerPx && unit === 'um' ? 'um' : 'px';

  const siblings = useMemo(() => {
    if (!group || !report) return [];
    return groups
      .filter(g => g.trackId === group.trackId && g.id !== group.id)
      .map(g => ({ group: g, m: report.measurements[g.id] }))
      .filter(x => x.m);
  }, [group, groups, report]);

  const tabs: { id: Tab; label: string; icon: typeof Activity }[] = [
    { id: 'curve', label: 'ESF / MTF 证据', icon: Activity },
    { id: 'phase', label: '相位互补', icon: BarChart3 },
    { id: 'range', label: '空间范围取舍', icon: Ruler },
  ];

  return (
    <section className="acc-evidence" aria-label="测量证据">
      <div className="acc-evidence-tabs">
        {tabs.map(t => (
          <button key={t.id} type="button" className={`acc-tab${tab === t.id ? ' active' : ''}`}
            aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>
            <t.icon size={14} /> {t.label}
          </button>
        ))}
        <div className="acc-evidence-unit">
          <button type="button" className={effectiveUnit === 'px' ? 'on' : ''} onClick={() => setUnit('px')}>cyc/px</button>
          <button type="button" className={effectiveUnit === 'um' ? 'on' : ''} disabled={!umPerPx} onClick={() => setUnit('um')}>cyc/µm</button>
        </div>
      </div>

      <div className="acc-evidence-body">
        {!group || !measurement || !photo || !report ? (
          <div className="acc-evidence-empty">
            <p>点击画面中的彩色边段，或右侧边组列表中的任意结果，查看该边的 ESF、MTF、像素相位与空间范围证据。</p>
            {report?.comparison && (
              <div className="acc-evidence-delta">
                <h3>两方向 ΔMTF（重叠可比频段）</h3>
                <DeltaChart curve={report.comparison.deltaCurve} um={!!umPerPx} />
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="acc-evidence-meta">
              <strong className={`acc-group-title axis-${group.axis}`}>{group.id}</strong>
              <span className="acc-group-loc">{group.location} · {photo.name}</span>
              <span className={`acc-role-badge role-${group.role}`}>{roleLabel(group.role)}</span>
              {!group.included && <span className="acc-excluded-badge">当前未纳入</span>}
              <div className="acc-chips">
                <Chip label="σ" value={`${measurement.sigmaPx.toFixed(2)} px`} />
                <Chip label="σ 95% CI" value={`[${measurement.sigmaCi[0].toFixed(2)}, ${measurement.sigmaCi[1].toFixed(2)}]`} />
                <Chip label="MTF50" value={effectiveUnit === 'um' && measurement.mtf50Um != null ? `${measurement.mtf50Um.toFixed(3)} cyc/µm` : `${measurement.mtf50Px.toFixed(3)} cyc/px`} tone="#a7e8c3" />
                <Chip label="边长" value={measurement.lengthUm != null ? `${measurement.lengthPx.toFixed(0)} px / ${measurement.lengthUm.toFixed(1)} µm` : `${measurement.lengthPx.toFixed(0)} px`} />
                <Chip label="相位覆盖" value={`${(measurement.phaseCoverage * 100).toFixed(0)}%`} />
                <Chip label="拟合 RMSE" value={measurement.fitResidual.toFixed(4)} />
              </div>
            </div>

            {tab === 'curve' && (
              <div className="acc-chart-grid">
                <div className="acc-chart-card"><EsfChart measurement={measurement} /></div>
                <div className="acc-chart-card"><MtfChart measurement={measurement} xUnit={effectiveUnit} umPerPx={umPerPx} /></div>
              </div>
            )}

            {tab === 'phase' && (
              <div className="acc-phase-grid">
                <div className="acc-chart-card">
                  <PhaseStrip hist={measurement.phaseHist} coverage={measurement.phaseCoverage}
                    title={`本条边（${group.id}）的像素相位`} />
                  <p className="chart-note">短边倾角小、长度短，单条边的相位扫过有限（覆盖 {(measurement.phaseCoverage * 100).toFixed(0)}%）；不同相位帧的小数平移互补后，同一边轨的相位 bin 被填满。</p>
                </div>
                <div className="acc-chart-card">
                  <h4 className="acc-sibling-title">同一边轨在其他互补照片中的相位覆盖</h4>
                  {siblings.length === 0 && <p className="chart-note">该边轨没有其他照片观测。</p>}
                  {siblings.map(({ group: sg, m }) => (
                    <div key={sg.id} className="acc-sibling-row">
                      <span className="mono acc-sibling-id">{sg.photoId}</span>
                      <div className="acc-mini-bars">
                        {m.phaseHist.map((b, i) => (
                          <i key={i} style={{ height: `${Math.max(8, (b.count / Math.max(1, ...m.phaseHist.map(x => x.count))) * 100)}%`, background: b.count ? '#7fd6a8' : '#3a453e' }} title={`phase ${b.phase.toFixed(1)}: ${b.count}`} />
                        ))}
                      </div>
                      <span className="mono acc-sibling-cov">{(m.phaseCoverage * 100).toFixed(0)}%</span>
                      <span className="mono acc-sibling-sigma">σ {m.sigmaPx.toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'range' && (
              <div className="acc-chart-card acc-range-card">
                <RadiusTradeoff group={group} photo={photo} />
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function roleLabel(role: EdgeGroup['role']): string {
  switch (role) {
    case 'corner-fit': return '角落短边·拟合';
    case 'corner-holdout': return '角落短边·留出';
    case 'nearby-long': return '邻近长边·陷阱';
    case 'detected': return '自动检测';
    case 'manual': return '手工边';
  }
}
