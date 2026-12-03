import type { Composite } from '../../../shared/document';
import { rasterCanvas } from '../../../shared/rasterCanvas';

export function encodePng(value: Composite) {
  return new Promise<Blob>((resolve, reject) => {
    const canvas = rasterCanvas(value);
    canvas.toBlob(blob => {
      canvas.width = 1;
      canvas.height = 1;
      if (blob) resolve(blob);
      else reject(Error('浏览器未能编码 PNG。'));
    }, 'image/png');
  });
}
