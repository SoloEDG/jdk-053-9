import { useEffect, useRef } from 'react';
import type { Composite } from '../../../shared/document';

export function CompositeCanvas({ value, sourceMap }: { value?: Composite; sourceMap: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    if (!value) {
      canvas.width = 1;
      canvas.height = 1;
      return;
    }
    canvas.width = value.width;
    canvas.height = value.height;
    if (!sourceMap) {
      canvas.getContext('2d')!.putImageData(new ImageData(value.pixels, value.width, value.height), 0, 0);
      return;
    }
    const pixels = new Uint8ClampedArray(value.pixels);
    const palette = [[134, 233, 181], [92, 164, 247], [237, 172, 112], [220, 148, 191], [194, 215, 117]];
    value.source.forEach((frame, index) => {
      if (frame === 255) return;
      const accent = palette[frame % palette.length];
      const group = Math.floor(frame / palette.length);
      for (let channel = 0; channel < 3; channel++) pixels[index * 4 + channel] = pixels[index * 4 + channel] * .35 + accent[channel] * (.65 - group * .10);
    });
    canvas.getContext('2d')!.putImageData(new ImageData(pixels, value.width, value.height), 0, 0);
  }, [value, sourceMap]);
  return <canvas ref={ref} aria-label={sourceMap ? '像素来源图' : '焦点合成画布'} />;
}
