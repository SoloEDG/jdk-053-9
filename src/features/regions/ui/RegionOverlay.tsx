import { useState, type PointerEvent } from 'react';
import type { Point, Rect, Region, Size } from '../../../shared/document';
import { clampPixel, rectangleBetween } from '../../../shared/geometry';
import { regionLabel } from '../model/selection';

export function RegionOverlay({ size, regions, editing, add }: {
  size: Size; regions: Region[]; editing: boolean; add: (bounds: Rect) => void;
}) {
  const [draft, setDraft] = useState<{ pointer: number; first: Point; last: Point }>();
  function pixel(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return clampPixel({
      x: (event.clientX - bounds.left) * size.width / bounds.width,
      y: (event.clientY - bounds.top) * size.height / bounds.height,
    }, size);
  }
  function box(bounds: Rect) {
    return {
      left: `${bounds.x / size.width * 100}%`, top: `${bounds.y / size.height * 100}%`,
      width: `${bounds.width / size.width * 100}%`, height: `${bounds.height / size.height * 100}%`,
    };
  }
  return <div className={`region-overlay${editing ? ' editing' : ''}`}
    onPointerDown={event => {
      if (!editing || event.button !== 0 || !event.isPrimary) return;
      const first = pixel(event);
      event.currentTarget.setPointerCapture(event.pointerId);
      setDraft({ pointer: event.pointerId, first, last: first });
    }}
    onPointerMove={event => {
      if (!draft || draft.pointer !== event.pointerId) return;
      setDraft({ ...draft, last: pixel(event) });
    }}
    onPointerCancel={() => setDraft(undefined)}
    onLostPointerCapture={() => setDraft(undefined)}
    onPointerUp={event => {
      if (!draft || draft.pointer !== event.pointerId) return;
      const bounds = rectangleBetween(draft.first, pixel(event));
      setDraft(undefined);
      if (editing) add(bounds);
    }}>
    {regions.map((region, index) => <div key={region.id} className="region-outline" style={box(region.bounds)} title={regionLabel(region.bounds)}><span>{index + 1}</span></div>)}
    {draft && <div className="region-outline draft" style={box(rectangleBetween(draft.first, draft.last))} />}
  </div>;
}
