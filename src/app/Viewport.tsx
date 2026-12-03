import { Focus, Layers, Maximize, Minus, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Size } from '../shared/document';
import { fitInside } from '../shared/rasterCanvas';

export function Viewport({ size, title, mode, setMode, pending, error, editing, children }: {
  size?: Size; title: string; mode: 'composite' | 'inspection' | 'sources';
  setMode: (mode: 'composite' | 'inspection' | 'sources') => void;
  pending: boolean; error?: string; editing: boolean; children: ReactNode;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<Size>({ width: 680, height: 560 });
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setViewport({
      width: Math.max(1, entry.contentRect.width - 72),
      height: Math.max(1, entry.contentRect.height - 66),
    }));
    observer.observe(surface.current!);
    return () => observer.disconnect();
  }, []);
  const fit = size && fitInside(size, viewport);
  return <section className="viewport" aria-label="工作画布">
    <div className="viewer-toolbar">
      <div className="viewer-modes segmented" aria-label="画布模式">
        <button type="button" aria-pressed={mode === 'composite'} onClick={() => setMode('composite')}><Layers size={15} /> 合成预览</button>
        <button type="button" aria-pressed={mode === 'inspection'} onClick={() => setMode('inspection')}><Focus size={15} /> 焦平面</button>
        <button type="button" aria-pressed={mode === 'sources'} onClick={() => setMode('sources')}>像素来源</button>
      </div>
      <div className="zoom-tools">
        <button type="button" className="icon-button" title="缩小" aria-label="缩小" disabled={zoom <= .5} onClick={() => setZoom(Math.max(.5, zoom - .25))}><Minus size={15} /></button>
        <output className="mono" aria-label="画面缩放">{Math.round(zoom * 100)}%</output>
        <button type="button" className="icon-button" title="放大" aria-label="放大" disabled={zoom >= 3} onClick={() => setZoom(Math.min(3, zoom + .25))}><Plus size={15} /></button>
        <button type="button" className="icon-button" title="适应画布" aria-label="适应画布" onClick={() => setZoom(1)}><Maximize size={15} /></button>
      </div>
    </div>
    <div className="canvas-surface" ref={surface}>
      {fit && <div className="canvas-scroll-area" style={{ minWidth: fit.width * zoom + 40, minHeight: fit.height * zoom + 46 }}>
        <figure className="specimen" aria-label={title} style={{ width: fit.width * zoom, height: fit.height * zoom }}>{children}</figure>
      </div>}
      {!fit && <div className="empty-canvas">{error ?? '等待照片序列'}</div>}
    </div>
    <div className="viewer-footer">
      <span className="viewer-filename"><i /> {title}</span>
      <span className="viewer-state" role="status">{error ?? (pending ? '正在合成…' : editing ? '框选区域' : '')}</span>
      <span className="mono">{size ? `${size.width} × ${size.height} px` : '—'}</span>
    </div>
  </section>;
}
