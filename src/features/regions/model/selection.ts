import type { Frame, Rect, Region } from '../../../shared/document';

export function regionFromSelection(bounds: Rect, frame: Frame): Region {
  return { id: crypto.randomUUID(), frameId: frame.id, bounds };
}

export function regionLabel(bounds: Rect) {
  return `${bounds.x}, ${bounds.y} · ${bounds.width} × ${bounds.height}`;
}
