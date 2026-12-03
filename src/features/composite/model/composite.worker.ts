import type { Composite, Frame, Point, Region } from '../../../shared/document';
import { composeStack, type FocusFrame } from '../lib/composeStack';
import { focusScore } from '../lib/focusScore';

export type CompositeRequest =
  | { type: 'frames'; frames: Pick<Frame, 'id' | 'width' | 'height' | 'pixels'>[] }
  | { type: 'render'; revision: number; offsets: Record<string, Point>; regions: Region[] };
export type CompositeResponse = { revision: number; value: Composite } | { error: string };

let frames: FocusFrame[] = [];

self.onmessage = (event: MessageEvent<CompositeRequest>) => {
  try {
    const request = event.data;
    if (request.type === 'frames') {
      frames = request.frames.map(frame => ({ ...frame, scores: focusScore(frame) }));
      return;
    }
    const value = composeStack(frames, request.offsets, request.regions);
    self.postMessage({ revision: request.revision, value } satisfies CompositeResponse, {
      transfer: [value.pixels.buffer, value.source.buffer],
    });
  } catch {
    self.postMessage({ error: '无法完成合成。请试用像素尺寸更小的序列。' } satisfies CompositeResponse);
  }
};
