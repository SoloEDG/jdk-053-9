import type { Point, Size } from '../../../shared/document';

export function editableOffset(input: number, size: Size) {
  const limit = Math.max(size.width, size.height);
  if (!Number.isFinite(input)) return 0;
  return Math.max(-limit, Math.min(limit, Math.round(input)));
}

export function offsetText(point: Point) {
  const signed = (value: number) => value > 0 ? `+${value}` : String(value);
  return `X ${signed(point.x)} · Y ${signed(point.y)} px`;
}
