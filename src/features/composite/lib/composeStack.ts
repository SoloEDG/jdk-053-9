import { origin, type Composite, type Frame, type Point, type Region } from '../../../shared/document';

export type FocusFrame = Pick<Frame, 'id' | 'width' | 'height' | 'pixels'> & { scores: Float32Array };

export function composeStack(frames: FocusFrame[], offsets: Record<string, Point>, regions: Region[]): Composite {
  const { width, height } = frames[0];
  const length = width * height;
  const pixels = new Uint8ClampedArray(length * 4);
  const source = new Uint8Array(length).fill(255);
  const best = new Float32Array(length).fill(-1);
  const frameIds = frames.map(frame => frame.id);
  let covered = 0;

  function write(frame: FocusFrame, frameIndex: number, target: number, sample: number) {
    if (source[target] === 255) covered++;
    source[target] = frameIndex;
    for (let channel = 0; channel < 4; channel++) pixels[target * 4 + channel] = frame.pixels[sample * 4 + channel];
  }

  frames.forEach((frame, frameIndex) => {
    const offset = offsets[frame.id] ?? origin;
    for (let y = Math.max(0, offset.y); y < Math.min(height, offset.y + frame.height); y++) {
      for (let x = Math.max(0, offset.x); x < Math.min(width, offset.x + frame.width); x++) {
        const target = y * width + x;
        const sample = (y - offset.y) * frame.width + x - offset.x;
        if (frame.pixels[sample * 4 + 3] && frame.scores[sample] > best[target]) {
          best[target] = frame.scores[sample];
          write(frame, frameIndex, target, sample);
        }
      }
    }
  });

  for (const { frameId, bounds } of regions) {
    const frameIndex = frameIds.indexOf(frameId);
    if (frameIndex < 0) continue;
    const frame = frames[frameIndex];
    const offset = offsets[frameId] ?? origin;
    const startX = Math.max(0, offset.x, bounds.x);
    const endX = Math.min(width, offset.x + frame.width, bounds.x + bounds.width);
    const startY = Math.max(0, offset.y, bounds.y);
    const endY = Math.min(height, offset.y + frame.height, bounds.y + bounds.height);
    for (let y = startY; y < endY; y++) {
      for (let x = startX; x < endX; x++) {
        const sample = (y - offset.y) * frame.width + x - offset.x;
        if (frame.pixels[sample * 4 + 3]) write(frame, frameIndex, y * width + x, sample);
      }
    }
  }
  return { width, height, pixels, source, frameIds, covered };
}
