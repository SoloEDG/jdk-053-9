export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Rect = Point & Size;
export type Raster = Size & { pixels: Uint8ClampedArray<ArrayBuffer> };

export type Frame = Raster & {
  id: string;
  name: string;
  thumbnail: string;
};

export type Region = {
  id: string;
  frameId: string;
  bounds: Rect;
};

export type StackDocument = {
  frames: Frame[];
  activeId: string | null;
  offsets: Record<string, Point>;
  regions: Region[];
};

export type Composite = Raster & {
  source: Uint8Array<ArrayBuffer>;
  frameIds: string[];
  covered: number;
};

export const origin: Point = { x: 0, y: 0 };
