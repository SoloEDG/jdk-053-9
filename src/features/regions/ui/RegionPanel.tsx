import { ScanLine, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import type { StackCommand } from '../../../shared/commands';
import type { Composite, Frame, StackDocument } from '../../../shared/document';
import { rasterCanvas } from '../../../shared/rasterCanvas';
import { drawSample, sampleCenter } from '../lib/sampleComposite';
import { regionLabel } from '../model/selection';

export function RegionPanel({ stack, active, value, editing, toggle, dispatch }: {
  stack: StackDocument; active?: Frame; value?: Composite; editing: boolean; toggle: () => void;
  dispatch: (command: StackCommand) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = stack.regions.at(-1);
  const sample = value && latest ? sampleCenter(value, latest.bounds) : undefined;
  const image = useMemo(() => value && latest ? rasterCanvas(value) : undefined, [value, !!latest]);

  useEffect(() => {
    if (canvas.current && image && latest) drawSample(canvas.current, image, latest.bounds);
  }, [image, latest]);

  return <section className="tool-section" aria-labelledby="region-title">
    <div className="panel-heading"><ScanLine size={16} /><h2 id="region-title">区域选择</h2><span className="count">{stack.regions.length}</span></div>
    <button className="outlined region-button" type="button" aria-pressed={editing} disabled={!active} onClick={toggle}><ScanLine size={16} />{editing ? '取消框选' : '框选区域'}</button>
    {stack.regions.length > 0 && <ol className="region-list">
      {stack.regions.map((region, index) => <li key={region.id}>
        <span className="region-index">{index + 1}</span>
        <span className="region-description"><span title={stack.frames.find(frame => frame.id === region.frameId)?.name}>{stack.frames.find(frame => frame.id === region.frameId)?.name}</span><span className="mono">{regionLabel(region.bounds)}</span></span>
        <button className="icon-button" type="button" aria-label={`移除区域 ${index + 1}`} title="移除区域" onClick={() => dispatch({ type: 'region.remove', id: region.id })}><Trash2 size={14} /></button>
      </li>)}
    </ol>}
    {latest && <div className="sample-panel">
      <div className="form-caption"><span>局部取样</span><span className="mono">区域 {stack.regions.length}</span></div>
      <div className="sample-image">{value ? <canvas ref={canvas} aria-label="局部取样画布" /> : <span>更新中…</span>}</div>
      {sample && <output className="sample-reading mono" aria-label="中心像素">
        {sample.frameId ? `${stack.frames.findIndex(frame => frame.id === sample.frameId) + 1} · RGB ${Array.from(sample.rgba.slice(0, 3)).join(' / ')}` : '中心无覆盖'}
      </output>}
    </div>}
  </section>;
}
