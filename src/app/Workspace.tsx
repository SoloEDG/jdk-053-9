import { Microscope, Layers, Ruler } from 'lucide-react';
import { useReducer, useState } from 'react';
import { CompositeCanvas, useComposite } from '../features/composite';
import { ExportButton } from '../features/export';
import { FocusPlaneCanvas, InspectionPanel, type InspectionMode } from '../features/inspection';
import { regionFromSelection, RegionOverlay, RegionPanel } from '../features/regions';
import { SequencePanel } from '../features/sequence';
import { AcceptanceView } from '../features/acceptance';
import { origin } from '../shared/document';
import { emptyStack, stackReducer } from './stackReducer';
import { Viewport } from './Viewport';

type WorkbenchView = 'stack' | 'acceptance';

export function Workspace() {
  const [stack, dispatch] = useReducer(stackReducer, emptyStack);
  const [mode, setMode] = useState<'composite' | 'inspection' | 'sources'>('composite');
  const [inspection, setInspection] = useState<InspectionMode>('overlay');
  const [selectionFrame, setSelectionFrame] = useState<string>();
  const [view, setView] = useState<WorkbenchView>('stack');
  const reference = stack.frames[0];
  const active = stack.frames.find(frame => frame.id === stack.activeId);
  const offset = active ? stack.offsets[active.id] ?? origin : origin;
  const editing = !!active && selectionFrame === active.id;
  const { value, previous, pending, error } = useComposite(stack);
  const coverage = value && value.covered / (value.width * value.height);
  const title = mode === 'inspection' ? active?.name ?? '焦平面' : mode === 'sources' ? '像素来源' : '焦点合成';
  return (
    <div className="workspace">
    <header className="masthead">
      <div className="brand"><span className="brand-symbol"><Microscope size={23} strokeWidth={1.65} /></span>
        <div><h1>焦栈</h1><p>显微摄影焦点合成台</p></div>
      </div>
      <nav className="view-switch segmented" aria-label="工作台切换">
        <button type="button" aria-pressed={view === 'stack'} onClick={() => setView('stack')}><Layers size={15} /> 焦点合成</button>
        <button type="button" aria-pressed={view === 'acceptance'} onClick={() => setView('acceptance')}><Ruler size={15} /> 分辨验收</button>
      </nav>
      {view === 'stack' && <ExportButton value={value} sourceName={reference?.name} />}
      {view === 'acceptance' && <span className="masthead-note mono">SLANT-EDGE SFR · 双方向</span>}
    </header>
    {view === 'acceptance' ? <AcceptanceView /> : (
    <main className="work-area">
      <SequencePanel stack={stack} dispatch={command => {
        if (command.type === 'select' || command.type === 'replace') setSelectionFrame(undefined);
        if (command.type === 'replace') setMode('composite');
        if (command.type === 'select') setMode('inspection');
        dispatch(command);
      }} />
      <Viewport size={reference} title={title} mode={mode} setMode={setMode} pending={pending} error={error} editing={editing}>
        {reference && active && (mode === 'inspection'
          ? <FocusPlaneCanvas reference={reference} active={active} offset={offset} mode={inspection} />
          : <CompositeCanvas value={value ?? previous} sourceMap={mode === 'sources'} />)}
        {reference && <RegionOverlay key={reference.id} size={reference} regions={stack.regions} editing={editing}
          add={bounds => {
            if (!active) return;
            dispatch({ type: 'region.add', region: regionFromSelection(bounds, active) });
            setSelectionFrame(undefined);
            setMode('composite');
          }} />}
      </Viewport>
      <aside className="tools" aria-label="检查与区域工具">
        <InspectionPanel active={active} reference={reference} offset={offset} mode={inspection} dispatch={dispatch}
          inspect={next => { setInspection(next); setMode('inspection'); }} />
        <RegionPanel stack={stack} active={active} value={value} editing={editing} dispatch={dispatch}
          toggle={() => setSelectionFrame(editing ? undefined : active?.id)} />
      </aside>
    </main>
    )}
    <footer className="workspace-footer">
      {view === 'acceptance' ? (
        <>
          <span className="mono">RESOLUTION ACCEPTANCE</span>
          <span>斜边 SFR / MTF50 · H 与 V 双方向 · 共同空间尺度</span>
          <span className="coverage">结论以门控与留出验证为准</span>
        </>
      ) : (
        <>
          <span className="mono">FOCAL STACK</span>
          <span>{stack.frames.length} 张照片 <span className="divider">/</span> {stack.regions.length} 个区域</span>
          <span className="coverage">{coverage === undefined ? '—' : `像素覆盖 ${(coverage * 100).toFixed(1)}%`}</span>
        </>
      )}
    </footer>
    </div>
  );
}
