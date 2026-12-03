import type { Point, Rect, Size } from './document';

export function contains(rect: Rect, point: Point) {
  return point.x >= rect.x && point.y >= rect.y &&
    point.x < rect.x + rect.width && point.y < rect.y + rect.height;
}

export function rectangleBetween(first: Point, last: Point): Rect {
  return {
    x: Math.min(first.x, last.x),
    y: Math.min(first.y, last.y),
    width: Math.abs(first.x - last.x) + 1,
    height: Math.abs(first.y - last.y) + 1,
  };
}

export function clampPixel(point: Point, size: Size): Point {
  return {
    x: Math.max(0, Math.min(size.width - 1, Math.floor(point.x))),
    y: Math.max(0, Math.min(size.height - 1, Math.floor(point.y))),
  };
}
