import { Crosshair, RotateCcw } from 'lucide-react';
import type { StackCommand } from '../../../shared/commands';
import { origin, type Frame, type Point } from '../../../shared/document';
import { editableOffset, offsetText } from '../model/alignment';
import type { InspectionMode } from '../lib/drawFocusPlane';

export function InspectionPanel({ active, reference, offset, mode, inspect, dispatch }: {
  active?: Frame; reference?: Frame; offset: Point; mode: InspectionMode;
  inspect: (mode: InspectionMode) => void; dispatch: (command: StackCommand) => void;
}) {
  const anchored = !active || active.id === reference?.id;
  function align(next: Point) {
    if (active && !anchored) dispatch({ type: 'align', id: active.id, offset: next });
  }
  return <section className="tool-section" aria-labelledby="inspection-title">
    <div className="panel-heading"><Crosshair size={16} /><h2 id="inspection-title">焦平面检查</h2></div>
    <div className="segmented inspection-modes" aria-label="比对方式">
      <button type="button" aria-pressed={mode === 'frame'} onClick={() => inspect('frame')}>原图</button>
      <button type="button" aria-pressed={mode === 'overlay'} onClick={() => inspect('overlay')}>叠加</button>
      <button type="button" aria-pressed={mode === 'difference'} onClick={() => inspect('difference')}>差分</button>
    </div>
    <div className="form-caption"><span>像素位移</span><span className="mono">{offsetText(offset)}</span></div>
    <div className="alignment-fields">
      {(['x', 'y'] as const).map(axis => <label key={axis}>{axis.toUpperCase()}
        <input aria-label={axis.toUpperCase() + ' 位移'} type="number" step={1} value={offset[axis]} disabled={anchored}
          onChange={event => reference && align({ ...offset, [axis]: editableOffset(event.currentTarget.valueAsNumber, reference) })} />
      </label>)}
      <button type="button" className="icon-button" aria-label="重置位移" title="重置位移" disabled={anchored} onClick={() => align(origin)}><RotateCcw size={15} /></button>
    </div>
    <div className="frame-reference"><span>参考帧</span><span title={reference?.name}>{reference?.name ?? '—'}</span></div>
  </section>;
}
