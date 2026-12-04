import { useRef } from 'react';
import { FileUp, FlaskConical, Ruler, ScanLine, Sparkles, Loader2 } from 'lucide-react';
import type { AcceptanceApi } from '../model/useAcceptance';
import type { CanvasTool } from './TargetCanvas';

function NumberField({ label, value, unit, onChange, step = 0.01, min = 0, hint }: {
  label: string; value: number | null; unit?: string; onChange: (v: number | null) => void;
  step?: number; min?: number; hint?: string;
}) {
  return (
    <label className="acc-field">
      <span className="acc-field-label">{label}{unit && <em>{unit}</em>}</span>
      <input type="number" step={step} min={min} value={value ?? ''}
        onChange={e => {
          const v = e.target.value === '' ? null : Number(e.target.value);
          onChange(v != null && (!Number.isFinite(v) || v < min) ? null : v);
        }} />
      {hint && <small className="acc-hint">{hint}</small>}
    </label>
  );
}

export function SetupPanel({ api, tool, setTool }: { api: AcceptanceApi; tool: CanvasTool; setTool: (t: CanvasTool) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const { calibration: cal, updateCalibration } = api;
  const resolvedScale = cal.micrometersPerPixel
    ?? (cal.scaleBarUm && cal.scaleBarPx ? cal.scaleBarUm / cal.scaleBarPx : null);

  return (
    <aside className="acc-setup" aria-label="验收设置">
      <section className="acc-section">
        <h2 className="acc-section-title"><FlaskConical size={15} /> 标版照片</h2>
        <button type="button" className="primary acc-full-btn" disabled={api.loadingDemo} onClick={api.loadDemo}>
          {api.loadingDemo ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />}
          载入斜边标版示例（5 张相位帧）
        </button>
        <button type="button" className="outlined acc-full-btn" onClick={() => fileRef.current?.click()} disabled={api.importing}>
          {api.importing ? <Loader2 size={15} className="spin" /> : <FileUp size={15} />}
          导入我的标版照片（可多选互补帧）
        </button>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden
          onChange={e => { if (e.target.files) void api.importFiles(Array.from(e.target.files)); e.target.value = ''; }} />
        {api.error && <p className="error acc-error">{api.error}</p>}
        <p className="acc-hint">示例含：左上角超短边、4 帧互补亚像素相位、邻近区异焦长边陷阱与留出边，尺度 0.4 µm/px。</p>
        <ul className="acc-photo-list">
          {api.photos.map((p, i) => (
            <li key={p.id}>
              <button type="button" className={`acc-photo-row${api.activePhoto?.id === p.id ? ' active' : ''}`}
                onClick={() => { api.setActivePhotoId(p.id); setTool('select'); }}>
                <span className="acc-photo-index mono">{String(i + 1).padStart(2, '0')}</span>
                <span className="acc-photo-text">
                  <span className="acc-photo-name">{p.name}</span>
                  <span className="acc-photo-focus">{p.focus}{p.shift ? ` · 相位平移 (${p.shift.x}, ${p.shift.y})px` : ''}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="acc-section">
        <h2 className="acc-section-title"><Ruler size={15} /> 实长尺度与误差界</h2>
        <NumberField label="共同空间尺度" value={cal.micrometersPerPixel} unit="µm/px" step={0.05} min={0.001}
          onChange={v => updateCalibration({ micrometersPerPixel: v })}
          hint={resolvedScale ? `当前等效 ${resolvedScale.toFixed(3)} µm/px（两方向共用）` : '填写 µm/px，或用下方标尺量取'} />
        <div className="acc-scale-measure">
          <NumberField label="标尺实长" value={api.scaleLengthUm} unit="µm" step={10} min={1}
            onChange={v => api.setScaleLengthUm(v ?? 100)} />
          <button type="button" className={`outlined acc-tool-btn${tool === 'measure-scale' ? ' pressed' : ''}`}
            onClick={() => setTool(tool === 'measure-scale' ? 'select' : 'measure-scale')}>
            <Ruler size={14} /> {tool === 'measure-scale' ? '在图上拖量…' : '量取画面标尺'}
          </button>
          {cal.scaleBarPx != null && <p className="acc-hint mono">标尺像素跨度 {cal.scaleBarPx.toFixed(1)} px → {(api.scaleLengthUm / cal.scaleBarPx).toFixed(3)} µm/px</p>}
        </div>
        <NumberField label="标版边缘模糊界（1σ 上界）" value={cal.edgeBlurBoundUm} unit="µm" step={0.01} min={0}
          onChange={v => updateCalibration({ edgeBlurBoundUm: v ?? 0 })}
          hint="标版斜边自身非理想阶跃的等效模糊上界" />
        <NumberField label="对齐误差界（配准抖动 1σ 上界）" value={cal.alignErrorPx} unit="px" step={0.05} min={0}
          onChange={v => updateCalibration({ alignErrorPx: v ?? 0 })}
          hint="多帧亚像素相位融合的残差对齐不确定度" />
      </section>

      <section className="acc-section">
        <h2 className="acc-section-title"><ScanLine size={15} /> 边选择与空间范围</h2>
        <div className="acc-tool-row">
          <button type="button" className={`outlined acc-tool-btn${tool === 'draw-edge' ? ' pressed' : ''}`}
            onClick={() => setTool(tool === 'draw-edge' ? 'select' : 'draw-edge')}>
            <ScanLine size={14} /> {tool === 'draw-edge' ? '沿边拖拽中…' : '手绘边段'}
          </button>
          <button type="button" className={`outlined acc-tool-btn${api.showCandidates ? ' pressed' : ''}`}
            aria-pressed={api.showCandidates} onClick={() => api.setShowCandidates(!api.showCandidates)}>
            检测候选 {api.showCandidates ? '开' : '关'}
          </button>
        </div>
        <label className="acc-field">
          <span className="acc-field-label">剖面半宽 R <em className="mono">{api.radius.toFixed(0)} px</em></span>
          <input type="range" min={6} max={16} step={1} value={api.radius}
            onChange={e => api.setRadius(Number(e.target.value))} className="acc-range" />
          <small className="acc-hint">R 决定 ESF/MTF 取用的空间范围；拖动后全量重算，右侧证据可看 R 扫描。</small>
        </label>
        <button type="button" className="outlined acc-full-btn" onClick={api.toggleTrapInclusion}>
          切换附近长边（陷阱边）纳入
        </button>
      </section>

      <section className="acc-section acc-workflow">
        <h2 className="acc-section-title">验收流程</h2>
        <ol>
          <li>导入带实长标版，标定 µm/px，填写两项误差界。</li>
          <li>按焦位/位置选择同方向边组（点画布边段或列表）。</li>
          <li>角落短边用多帧互补相位融合；一致性门控通过才合并。</li>
          <li>排除邻近异焦长边，查看共同尺度下的 Δ 与重叠频段。</li>
          <li>用留出同条件边验证预测，点击结果查看相位/范围证据。</li>
        </ol>
      </section>
    </aside>
  );
}
