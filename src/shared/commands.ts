import type { Frame, Point, Region } from './document';

export type StackCommand =
  | { type: 'replace'; frames: Frame[] }
  | { type: 'select'; id: string }
  | { type: 'align'; id: string; offset: Point }
  | { type: 'region.add'; region: Region }
  | { type: 'region.remove'; id: string };
