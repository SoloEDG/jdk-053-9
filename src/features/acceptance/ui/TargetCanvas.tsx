import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { EdgeGroup, TargetPhoto } from '../model/types';
import type { DetectedEdge } from '../lib/detectEdges';
import type { Point } from '../../../shared/document';
import { fitInside } from '../../../shared/rasterCanvas';
import { H_COLOR, TRAP_COLOR, V_COLOR, WARN_COLOR } from './Charts';

export type CanvasTool = 'select' | 'draw-edge' | 'measure-scale';

interface Draft { first: Point; last: Point; pointerId: number }

export function TargetCanvas({ photo, groups, candidates, showCandidates, selectedGroupId, tool,
  onSelectGroup, onAddSegment, onMeasureScale, onAddCandidate }: {
  photo: TargetPhoto | null;
  groups: EdgeGroup[];
  candidates: DetectedEdge[];
  showCandidates: boolean;
  selectedGroupId: string | null;
  tool: CanvasTool;
  onSelectGroup: (id: string) => void;
  onAddSegment: (photoId: string, a: Point, b: Point) => void;
  onMeasureScale: (a: Point, b: Point) => void;
  onAddCandidate: (photoId: string, edge: DetectedEdge) => void;
}) {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [viewport, setViewport] = useState({ width: 800, height: 520 });
  const [draft, setDraft] = useState<Draft | null>(null);

  useLayoutEffect(() => {
    const el = surfaceRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setViewport({
      width: Math.max(120, entry.contentRect.width),
      height: Math.max(120, entry.contentRect.height),
    }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !photo?.pixels) return;
    canvas.width = photo.width;
    canvas.height = photo.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const data = new Uint8ClampedArray(photo.pixels);
    ctx.putImageData(new ImageData(data, photo.width, photo.height), 0, 0);
  }, [photo]);

  if (!photo) {
    return <div className="target-canvas-surface" ref={surfaceRef}><div className="empty-canvas">导入照片或载入验收示例后开始。</div></div>;
  }

  const fit = fitInside({ width: photo.width, height: photo.height }, { width: viewport.width - 28, height: viewport.height - 28 });
  const photoGroups = groups.filter(g => g.photoId === photo.id);
  const registeredKeys = new Set(photoGroups.map(g => `${Math.round((g.a.x + g.b.x) / 2)}_${Math.round((g.a.y + g.b.y) / 2)}`));
  const visibleCandidates = showCandidates
    ? candidates.filter(e => {
      const mx = Math.round((e.a.x + e.b.x) / 2);
      const my = Math.round((e.a.y + e.b.y) / 2);
      return !registeredKeys.has(`${mx}_${my}`);
    })
    : [];

  function toPixel(event: ReactPointerEvent<SVGSVGElement>): Point {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(photo!.width - 1, (event.clientX - rect.left) * photo!.width / rect.width)),
      y: Math.max(0, Math.min(photo!.height - 1, (event.clientY - rect.top) * photo!.height / rect.height)),
    };
  }

  function onPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (tool === 'select' || event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const p = toPixel(event);
    setDraft({ first: p, last: p, pointerId: event.pointerId });
  }
  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (!draft || draft.pointerId !== event.pointerId) return;
    setDraft({ ...draft, last: toPixel(event) });
  }
  function onPointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    if (!draft || draft.pointerId !== event.pointerId) return;
    const first = draft.first;
    const last = toPixel(event);
    setDraft(null);
    if (Math.hypot(last.x - first.x, last.y - first.y) < 8) return;
    if (tool === 'draw-edge') onAddSegment(photo!.id, first, last);
    if (tool === 'measure-scale') onMeasureScale(first, last);
  }

  const lineStyle = (g: EdgeGroup) => {
    const color = g.role === 'nearby-long' ? TRAP_COLOR : g.axis === 'H' ? H_COLOR : V_COLOR;
    const selected = g.id === selectedGroupId;
    return {
      stroke: color,
      strokeWidth: selected ? 4.5 : g.role === 'nearby-long' ? 3.2 : 2.6,
      strokeOpacity: g.included ? 0.95 : 0.32,
      strokeDasharray: g.role === 'corner-holdout' ? '9 5' : g.role === 'detected' || g.role === 'manual' ? '6 4' : undefined,
      filter: selected ? 'drop-shadow(0 0 5px rgba(167,232,195,.9))' : undefined,
    };
  };

  return (
    <div className="target-canvas-surface" ref={surfaceRef}>
      <div className="target-stage" style={{ width: fit.width, height: fit.height }}>
        <canvas ref={canvasRef} className="target-image" />
        <svg className={`target-overlay tool-${tool}`} viewBox={`0 0 ${photo.width} ${photo.height}`}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
          onPointerCancel={() => setDraft(null)}>
          {photoGroups.map(g => {
            const st = lineStyle(g);
            return (
              <g key={g.id}>
                <line x1={g.a.x} y1={g.a.y} x2={g.b.x} y2={g.b.y}
                  stroke="transparent" strokeWidth={16} style={{ cursor: 'pointer' }}
                  onPointerDown={e => e.stopPropagation()}
                  onClick={e => { e.stopPropagation(); onSelectGroup(g.id); }}>
                  <title>{`${g.id} · ${g.axis} 向 · ${g.location}${g.included ? '' : '（未纳入）'}`}</title>
                </line>
                <line x1={g.a.x} y1={g.a.y} x2={g.b.x} y2={g.b.y} {...st} pointerEvents="none" strokeLinecap="round" />
                {selectedGroupId === g.id && (
                  <circle cx={(g.a.x + g.b.x) / 2} cy={(g.a.y + g.b.y) / 2} r={5} fill={st.stroke} pointerEvents="none" />
                )}
              </g>
            );
          })}
          {visibleCandidates.map(e => (
            <line key={e.id} x1={e.a.x} y1={e.a.y} x2={e.b.x} y2={e.b.y}
              stroke="#9fb3a8" strokeWidth={1.6} strokeDasharray="4 4" strokeOpacity={0.55}
              style={{ cursor: 'copy' }}
              onPointerDown={ev => ev.stopPropagation()}
              onClick={ev => { ev.stopPropagation(); onAddCandidate(photo.id, e); }}>
              <title>{`检测候选 ${e.axis} 向 · 长 ${e.lengthPx}px · 置信 ${(e.confidence * 100).toFixed(0)}%（点击加入）`}</title>
            </line>
          ))}
          {draft && (
            <line x1={draft.first.x} y1={draft.first.y} x2={draft.last.x} y2={draft.last.y}
              stroke={tool === 'measure-scale' ? WARN_COLOR : '#ffffff'} strokeWidth={2.5}
              strokeDasharray="7 5" pointerEvents="none" />
          )}
        </svg>
        <div className="target-tool-hint">
          {tool === 'select' && '点击彩色边段查看证据；虚线灰边为自动检测候选（点击加入）'}
          {tool === 'draw-edge' && '在图上沿一条斜边拖拽绘制边段（方向按几何自动判定）'}
          {tool === 'measure-scale' && '沿画面标尺拖拽量取像素跨度，配合左侧标尺实长建立尺度'}
        </div>
      </div>
    </div>
  );
}
