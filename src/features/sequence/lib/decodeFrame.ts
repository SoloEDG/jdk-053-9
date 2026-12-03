import type { Frame } from '../../../shared/document';
import { fitInside } from '../../../shared/rasterCanvas';

export const maxFramePixels = 16_777_216;
export const maxStackPixels = 48_000_000;

export async function decodeFrame(blob: Blob, name: string, remainingPixels: number): Promise<Frame> {
  const bitmap = await createImageBitmap(blob);
  try {
    const { width, height } = bitmap;
    if (width > 8192 || height > 8192 || width * height > maxFramePixels) {
      throw Error(`${name} 的像素尺寸超出单张上限。`);
    }
    if (width * height > remainingPixels) throw Error('序列总像素超过 4800 万。');

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, width, height).data;

    const thumbnail = document.createElement('canvas');
    const size = fitInside(bitmap, { width: 144, height: 100 });
    thumbnail.width = Math.max(1, Math.round(size.width));
    thumbnail.height = Math.max(1, Math.round(size.height));
    thumbnail.getContext('2d')!.drawImage(bitmap, 0, 0, thumbnail.width, thumbnail.height);
    return { id: crypto.randomUUID(), name, width, height, pixels, thumbnail: thumbnail.toDataURL('image/webp') };
  } finally {
    bitmap.close();
  }
}
