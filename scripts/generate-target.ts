/**
 * 生成「双方向斜边验收标版」演示数据集（5 张 PNG + manifest）。
 *
 * 情形设计（与验收任务一一对应）：
 *  - 画面 1280×960，标定 0.4 µm/px；底部标尺 250px = 100 µm（带刻度与字样）。
 *  - 左上角角落 C：6 条很短的斜边（H 向 3 条 L≈46px，V 向 3 条 L≈42px），
 *    其中 H3/V3 为留出边；H1/H2、V1/V2 为拟合边。真实轻微各向异性：σ_H≈0.96，σ_V≈1.07px。
 *  - 照片 1/2/3/5 为角落焦位的互补像素相位帧（亚像素平移 0 / (0.37,0.21) / (-0.23,0.42) / (0.55,-0.30)），
 *    局部光学响应一致（±0.025px 抖动）。
 *  - 照片 4 为「邻近区 N」焦位：两条长得多的边（L≈168/176px），但局部离焦/场向响应不一致
 *    （σ_NH≈1.34，σ_NV≈1.92）——朴素并入会把局部离焦伪装成方向差异。
 *  - 右下 D 区若干未登记边作为自动检测候选与焦栈干扰。
 *
 * 运行：node_modules/.bin/tsx scripts/generate-target.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from './png';
import { erf } from '../src/features/acceptance/lib/math';

/** 标准正态 CDF（由已验证的 erf 导出）。 */
const Phi = (x: number) => 0.5 * (1 + erf(x / Math.SQRT2));

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, '..', 'public', 'acceptance');
mkdirSync(OUT_DIR, { recursive: true });

const W = 1280;
const H = 960;
const UM_PER_PX = 0.4;
const EDGE_BLUR_BOUND_UM = 0.12;
const ALIGN_ERROR_PX = 0.25;

type Pt = { x: number; y: number };
interface EdgeSpec {
  trackId: string;
  axis: 'H' | 'V';
  mid: Pt;
  length: number;
  angleDeg: number; // 边方向相对 +x 轴的角度（度）
  darkSide: 1 | -1; // 暗色 tile 位于引擎法线 n=(t.y,-t.x) 的哪一侧
  tileWidth: number;
  capExt: number;
  role: 'corner-fit' | 'corner-holdout' | 'nearby-long';
  location: string;
  condition: string;
  included: boolean;
  sigmaByPhoto: Record<number, number>; // photoIndex(0..4) → 渲染 σ(px)
}

function dirOf(angleDeg: number): Pt {
  const a = angleDeg * Math.PI / 180;
  return { x: Math.cos(a), y: Math.sin(a) };
}

function endpoints(spec: EdgeSpec): { a: Pt; b: Pt; t: Pt; n: Pt } {
  const t = dirOf(spec.angleDeg);
  const a = { x: spec.mid.x - t.x * spec.length / 2, y: spec.mid.y - t.y * spec.length / 2 };
  const b = { x: spec.mid.x + t.x * spec.length / 2, y: spec.mid.y + t.y * spec.length / 2 };
  const n = { x: t.y, y: -t.x };
  return { a, b, t, n };
}

// ---- 标版边布局 -------------------------------------------------------------
// 角落真实各向异性很小（σ_H≈0.92 vs σ_V≈1.00px，MTF50 相对差约 8%），
// 且边很短、倾角小、噪声/焦位抖动真实——验收的正确结论是「现有取样不足以承认方向差」。
const CORNER_SIGMA = { H: 0.92, V: 1.00 };
const cornerJitter = [0.0, 0.05, -0.04, 0, 0.06]; // 相位帧之间的微小焦位/响应抖动
const defocusedElsewhere = { H: [1.85, 1.9, 1.8, 1.7, 1.8], V: [2.25, 2.3, 2.2, 2.0, 2.2] };

const edges: EdgeSpec[] = [
  // 左上角角落：H 向（边近竖直，剖面沿 x）；很短、倾角仅 ~1.3°，单条边相位扫过 <1px
  { trackId: 'CH1', axis: 'H', mid: { x: 100, y: 82 }, length: 38, angleDeg: 88.7, darkSide: 1, tileWidth: 34, capExt: 10,
    role: 'corner-fit', location: '左上角角落·短边', condition: '角落C·同一局部响应', included: true,
    sigmaByPhoto: { 0: CORNER_SIGMA.H + cornerJitter[0] + 0.02, 1: CORNER_SIGMA.H + cornerJitter[1] + 0.01, 2: CORNER_SIGMA.H + cornerJitter[2], 4: CORNER_SIGMA.H + cornerJitter[4] + 0.02 } },
  { trackId: 'CH2', axis: 'H', mid: { x: 176, y: 84 }, length: 38, angleDeg: 88.9, darkSide: 1, tileWidth: 34, capExt: 10,
    role: 'corner-fit', location: '左上角角落·短边', condition: '角落C·同一局部响应', included: true,
    sigmaByPhoto: { 0: CORNER_SIGMA.H + 0.01, 1: CORNER_SIGMA.H + cornerJitter[1] + 0.03, 2: CORNER_SIGMA.H + cornerJitter[2] - 0.01, 4: CORNER_SIGMA.H + cornerJitter[4] + 0.01 } },
  { trackId: 'CH3', axis: 'H', mid: { x: 252, y: 82 }, length: 36, angleDeg: 88.6, darkSide: 1, tileWidth: 34, capExt: 10,
    role: 'corner-holdout', location: '左上角角落·留出短边', condition: '角落C·同一局部响应', included: false,
    sigmaByPhoto: { 0: CORNER_SIGMA.H + 0.01, 1: CORNER_SIGMA.H + cornerJitter[1] + 0.02, 2: CORNER_SIGMA.H + cornerJitter[2] - 0.02, 4: CORNER_SIGMA.H + cornerJitter[4] + 0.03 } },
  // 左上角角落：V 向（边近水平，剖面沿 y）
  { trackId: 'CV1', axis: 'V', mid: { x: 96, y: 178 }, length: 36, angleDeg: -1.6, darkSide: -1, tileWidth: 34, capExt: 10,
    role: 'corner-fit', location: '左上角角落·短边', condition: '角落C·同一局部响应', included: true,
    sigmaByPhoto: { 0: CORNER_SIGMA.V + cornerJitter[0] + 0.02, 1: CORNER_SIGMA.V + cornerJitter[1] + 0.01, 2: CORNER_SIGMA.V + cornerJitter[2], 4: CORNER_SIGMA.V + cornerJitter[4] + 0.02 } },
  { trackId: 'CV2', axis: 'V', mid: { x: 172, y: 182 }, length: 36, angleDeg: -1.3, darkSide: -1, tileWidth: 34, capExt: 10,
    role: 'corner-fit', location: '左上角角落·短边', condition: '角落C·同一局部响应', included: true,
    sigmaByPhoto: { 0: CORNER_SIGMA.V + 0.01, 1: CORNER_SIGMA.V + cornerJitter[1] + 0.02, 2: CORNER_SIGMA.V + cornerJitter[2] - 0.01, 4: CORNER_SIGMA.V + cornerJitter[4] + 0.01 } },
  { trackId: 'CV3', axis: 'V', mid: { x: 248, y: 178 }, length: 34, angleDeg: -1.8, darkSide: -1, tileWidth: 34, capExt: 10,
    role: 'corner-holdout', location: '左上角角落·留出短边', condition: '角落C·同一局部响应', included: false,
    sigmaByPhoto: { 0: CORNER_SIGMA.V + 0.01, 1: CORNER_SIGMA.V + cornerJitter[1] + 0.02, 2: CORNER_SIGMA.V + cornerJitter[2] - 0.02, 4: CORNER_SIGMA.V + cornerJitter[4] + 0.02 } },
  // 附近邻近区 N：长且局部离焦/各向异性（陷阱）。只在照片 4（焦位 N）登记。
  { trackId: 'NH1', axis: 'H', mid: { x: 470, y: 176 }, length: 168, angleDeg: 86.8, darkSide: 1, tileWidth: 42, capExt: 14,
    role: 'nearby-long', location: '顶部邻近区·稍长边', condition: '邻近N·异局部离焦', included: false,
    sigmaByPhoto: { 3: 1.34 } },
  { trackId: 'NV1', axis: 'V', mid: { x: 560, y: 332 }, length: 176, angleDeg: 2.2, darkSide: -1, tileWidth: 42, capExt: 14,
    role: 'nearby-long', location: '顶部邻近区·稍长边', condition: '邻近N·异局部离焦', included: false,
    sigmaByPhoto: { 3: 1.92 } },
];

// 右下干扰边（不登记，仅作自动检测候选与焦栈场景）。
interface Distractor { mid: Pt; length: number; angleDeg: number; axis: 'H' | 'V'; darkSide: 1 | -1; sigmas: number[]; }
const distractors: Distractor[] = [
  { mid: { x: 930, y: 660 }, length: 190, angleDeg: 89.2, axis: 'H', darkSide: 1, sigmas: [1.15, 0.95, 1.35, 1.05, 1.2] },
  { mid: { x: 1080, y: 700 }, length: 170, angleDeg: 88.4, axis: 'H', darkSide: -1, sigmas: [1.3, 1.05, 1.5, 0.95, 1.25] },
  { mid: { x: 1000, y: 800 }, length: 210, angleDeg: -1.6, axis: 'V', darkSide: -1, sigmas: [1.2, 1.0, 1.4, 1.1, 1.3] },
];

const photos = [
  { id: 'tgt-p1', file: 'edge-target-1.png', name: '标版-焦位C-相位0.png', focus: '角落焦位 · 相位 0', focusIndex: 0, shift: { x: 0, y: 0 }, seed: 101, noise: 0.018 },
  { id: 'tgt-p2', file: 'edge-target-2.png', name: '标版-焦位C-相位1.png', focus: '角落焦位 · 相位 1', focusIndex: 1, shift: { x: 0.37, y: 0.21 }, seed: 202, noise: 0.022 },
  { id: 'tgt-p3', file: 'edge-target-3.png', name: '标版-焦位C-相位2.png', focus: '角落焦位 · 相位 2', focusIndex: 2, shift: { x: -0.23, y: 0.42 }, seed: 303, noise: 0.02 },
  { id: 'tgt-p4', file: 'edge-target-4.png', name: '标版-焦位N-邻近区.png', focus: '邻近区焦位（长边）', focusIndex: 3, shift: { x: 0.1, y: -0.15 }, seed: 404, noise: 0.016 },
  { id: 'tgt-p5', file: 'edge-target-5.png', name: '标版-焦位C-补拍相位3.png', focus: '角落焦位 · 补拍相位 3', focusIndex: 4, shift: { x: 0.55, y: -0.3 }, seed: 505, noise: 0.022 },
];

// ---- 渲染 -------------------------------------------------------------------
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type GrayBuf = Float32Array;

function paintSoftTile(img: GrayBuf, spec: { a: Pt; t: Pt; n: Pt; length: number; tileWidth: number; capExt: number; darkSide: 1 | -1 },
  shift: Pt, sigmaLong: number, sigmaOther: number, dark: number) {
  const A = { x: spec.a.x + shift.x, y: spec.a.y + shift.y };
  const dn = { x: spec.n.x * spec.darkSide, y: spec.n.y * spec.darkSide };
  const L = spec.length, Wd = spec.tileWidth, ce = spec.capExt;
  // 局部坐标 u=(p-A)·t ∈ [-ce, L+ce]；v=(p-A)·dn ∈ [-4σ, Wd+4σ]
  const pad = 4 * Math.max(sigmaLong, sigmaOther) + 2;
  const corners = [
    { u: -ce - pad, v: -pad }, { u: L + ce + pad, v: -pad },
    { u: L + ce + pad, v: Wd + pad }, { u: -ce - pad, v: Wd + pad },
  ].map(c => ({ x: A.x + spec.t.x * c.u + dn.x * c.v, y: A.y + spec.t.y * c.u + dn.y * c.v }));
  const minX = Math.max(0, Math.floor(Math.min(...corners.map(p => p.x))));
  const maxX = Math.min(W - 1, Math.ceil(Math.max(...corners.map(p => p.x))));
  const minY = Math.max(0, Math.floor(Math.min(...corners.map(p => p.y))));
  const maxY = Math.min(H - 1, Math.ceil(Math.max(...corners.map(p => p.y))));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dx = x - A.x, dy = y - A.y;
      const u = dx * spec.t.x + dy * spec.t.y;
      const v = dx * dn.x + dy * dn.y;
      const aLong = Phi(v / sigmaLong);                 // 登记的软长边
      const aFar = Phi((Wd - v) / sigmaOther);        // 对侧
      const aCap0 = Phi((u + ce) / sigmaOther);        // A 端帽
      const aCap1 = Phi((L + ce - u) / sigmaOther);    // B 端帽
      const alpha = aLong * aFar * aCap0 * aCap1;
      const i = y * W + x;
      img[i] = img[i] * (1 - alpha) + dark * alpha;
    }
  }
}

function paintRect(img: GrayBuf, x0: number, y0: number, x1: number, y1: number, value: number, sigma = 0.5) {
  // 软边矩形（用于标尺），坐标为边界。
  const xa = Math.min(x0, x1), xb = Math.max(x0, x1), ya = Math.min(y0, y1), yb = Math.max(y0, y1);
  for (let y = Math.max(0, Math.floor(ya - 4 * sigma)); y <= Math.min(H - 1, Math.ceil(yb + 4 * sigma)); y++) {
    for (let x = Math.max(0, Math.floor(xa - 4 * sigma)); x <= Math.min(W - 1, Math.ceil(xb + 4 * sigma)); x++) {
      const ax = Phi((x - xa) / sigma) * Phi((xb - x) / sigma);
      const ay = Phi((y - ya) / sigma) * Phi((yb - y) / sigma);
      const alpha = ax * ay;
      const i = y * W + x;
      img[i] = img[i] * (1 - alpha) + value * alpha;
    }
  }
}

// 极简 5×7 点阵字（仅用于标尺字样 100um 与小标题）。
const FONT: Record<string, string[]> = {
  '0': ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  'u': ['.....', '.....', '#...#', '#...#', '#...#', '#..##', '.##.#'],
  'm': ['.....', '.....', '#...#', '##.##', '#.#.#', '#...#', '#...#'],
  'E': ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  'D': ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  'G': ['.###.', '#....', '#....', '#.###', '#...#', '#...#', '.###.'],
  'T': ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  'A': ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  'R': ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
  '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
};

function drawText(img: GrayBuf, text: string, x: number, y: number, scale: number, value: number) {
  let cx = x;
  for (const ch of text) {
    const glyph = FONT[ch] ?? FONT[' '];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row][col] !== '#') continue;
        for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) {
          const px = Math.round(cx + col * scale + sx);
          const py = Math.round(y + row * scale + sy);
          if (px >= 0 && px < W && py >= 0 && py < H) img[py * W + px] = value;
        }
      }
    }
    cx += 6 * scale;
  }
}

function renderPhoto(photoIndex: number): { png: Buffer; manifestEdges: unknown[] } {
  const photo = photos[photoIndex];
  const rand = mulberry(photo.seed);
  const img = new Float32Array(W * H);
  // 背景：浅灰 + 缓慢光照不均 + 极弱低频起伏。
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const nx = (x - W / 2) / (W / 2);
      const ny = (y - H / 2) / (H / 2);
      const illum = 0.028 * (1 - 0.5 * (nx * nx + ny * ny));
      const mottle = 0.006 * Math.sin(x * 0.011 + 1.7) * Math.sin(y * 0.013 + 0.4);
      img[y * W + x] = 0.855 + illum + mottle;
    }
  }

  const manifestEdges: unknown[] = [];

  // 登记边。
  for (const spec of edges) {
    const geo = endpoints(spec);
    const sigma = spec.sigmaByPhoto[photoIndex];
    if (sigma == null) continue; // 该边不在此照片登记（但场景仍渲染，使用默认离焦表）
    paintSoftTile(img, { ...geo, length: spec.length, tileWidth: spec.tileWidth, capExt: spec.capExt, darkSide: spec.darkSide },
      photo.shift, sigma, 0.75, 0.075);
    const a = { x: geo.a.x + photo.shift.x, y: geo.a.y + photo.shift.y };
    const b = { x: geo.b.x + photo.shift.x, y: geo.b.y + photo.shift.y };
    manifestEdges.push({
      id: `${spec.trackId}-${photo.id}`,
      photoId: photo.id,
      axis: spec.axis,
      a: { x: round2(a.x), y: round2(a.y) },
      b: { x: round2(b.x), y: round2(b.y) },
      trackId: spec.trackId,
      location: spec.location,
      condition: spec.condition,
      role: spec.role,
      split: spec.role === 'corner-holdout' ? 'holdout' : 'fit',
      included: spec.included,
      gtSigmaPx: sigma,
    });
  }
  // 未登记但场景中存在的登记边（在不登记的照片里按离焦表渲染）。
  for (const spec of edges) {
    if (spec.sigmaByPhoto[photoIndex] != null) continue;
    const geo = endpoints(spec);
    const table = spec.axis === 'H' ? defocusedElsewhere.H : defocusedElsewhere.V;
    const sigma = table[photoIndex];
    paintSoftTile(img, { ...geo, length: spec.length, tileWidth: spec.tileWidth, capExt: spec.capExt, darkSide: spec.darkSide },
      photo.shift, sigma, 0.9, 0.08);
  }
  // 右下干扰边。
  for (const d of distractors) {
    const geo = endpoints({ mid: d.mid, length: d.length, angleDeg: d.angleDeg });
    paintSoftTile(img, { ...geo, length: d.length, tileWidth: 36, capExt: 12, darkSide: d.darkSide },
      photo.shift, d.sigmas[photoIndex], 0.8, 0.085);
  }

  // 标尺（随标版整体平移）：250px = 100µm。
  const sbx = 64 + photo.shift.x, sby = 884 + photo.shift.y;
  paintRect(img, sbx, sby - 6, sbx + 250, sby + 6, 0.05, 0.55);
  paintRect(img, sbx - 2, sby - 14, sbx + 4, sby + 14, 0.05, 0.55);
  paintRect(img, sbx + 246, sby - 14, sbx + 254, sby + 14, 0.05, 0.55);
  drawText(img, '100um', Math.round(sbx + 88), Math.round(sby - 34), 3, 0.12);
  // 版面小标题。
  drawText(img, 'EDGE TARGET 2D', 900 + photo.shift.x, 56 + photo.shift.y, 3, 0.22);

  // 传感器噪声。
  for (let i = 0; i < img.length; i++) {
    img[i] = Math.max(0, Math.min(1, img[i] + (rand() - 0.5) * 2 * photo.noise));
  }

  const rgba = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const g = Math.round(img[i] * 255);
    rgba[i * 4] = g; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = g; rgba[i * 4 + 3] = 255;
  }
  const png = encodePng(W, H, rgba, 4);
  return { png, manifestEdges };
}

function round2(v: number): number { return Math.round(v * 100) / 100; }

const manifestPhotos: unknown[] = [];
const manifestEdgesAll: unknown[] = [];
for (let i = 0; i < photos.length; i++) {
  const { png, manifestEdges } = renderPhoto(i);
  writeFileSync(join(OUT_DIR, photos[i].file), png);
  manifestPhotos.push({
    id: photos[i].id, file: photos[i].file, name: photos[i].name, focus: photos[i].focus,
    focusIndex: photos[i].focusIndex, width: W, height: H, shift: photos[i].shift,
  });
  manifestEdgesAll.push(...manifestEdges);
  console.log(`written ${photos[i].file} (${(png.length / 1024).toFixed(0)} KB), registered edges ${manifestEdges.length}`);
}

const manifest = {
  id: 'slanted-edge-two-direction-acceptance-demo',
  title: '双方向斜边分辨验收标版（带实长，合成演示数据）',
  description: '左上角超短边 + 4 帧互补像素相位；顶部邻近区异焦长边为混淆陷阱；CH3/CV3 为留出边。',
  width: W, height: H,
  calibration: {
    micrometersPerPixel: UM_PER_PX,
    scaleBarUm: 100,
    scaleBarPx: 250,
    edgeBlurBoundUm: EDGE_BLUR_BOUND_UM,
    alignErrorPx: ALIGN_ERROR_PX,
  },
  photos: manifestPhotos,
  edges: manifestEdgesAll,
};
writeFileSync(join(OUT_DIR, 'target-manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`manifest written: ${manifestEdgesAll.length} edge records → ${join(OUT_DIR, 'target-manifest.json')}`);
