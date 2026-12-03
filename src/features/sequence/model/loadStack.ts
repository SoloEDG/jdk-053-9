import type { Frame } from '../../../shared/document';
import { decodeFrame, maxStackPixels } from '../lib/decodeFrame';

const maxFrames = 24;
const sampleNames = Array.from({ length: 5 }, (_, index) => `calcite-${index + 1}.webp`);

export async function loadStack(sources: { name: string; read: () => Promise<Blob> }[]) {
  if (sources.length > maxFrames) throw Error('每个序列最多包含 24 张图片。');
  const frames: Frame[] = [];
  let remainingPixels = maxStackPixels;
  for (const source of sources) {
    const frame = await decodeFrame(await source.read(), source.name, remainingPixels);
    frames.push(frame);
    remainingPixels -= frame.width * frame.height;
  }
  return frames;
}

export function importStack(files: File[]) {
  const sorted = [...files].sort((first, last) => first.name.localeCompare(last.name, undefined, { numeric: true }));
  return loadStack(sorted.map(file => ({ name: file.name, read: async () => file })));
}

export function demoStack() {
  return loadStack(sampleNames.map(name => ({
    name,
    read: async () => {
      const response = await fetch(`${import.meta.env.BASE_URL}specimen/${name}`);
      if (!response.ok) throw Error('无法加载示例照片。');
      return response.blob();
    },
  })));
}
