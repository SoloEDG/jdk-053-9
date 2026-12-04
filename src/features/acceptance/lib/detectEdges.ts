import type { EdgeGroup, Axis, TargetPhoto } from '../model/types';
import type { Point } from '../../../shared/document';

export interface DetectedEdge {
  id: string;
  axis: Axis;
  a: Point;
  b: Point;
  lengthPx: number;
  confidence: number;
  meanGradient: number;
  /** Hough 法向角（弧度）。 */
  theta: number;
  rho: number;
}

export interface DetectOptions {
  /** 梯度阈值（0..1 灰度差尺度）。 */
  gradientThreshold?: number;
  /** 最小边段长度 px。 */
  minLength?: number;
  /** 角度容差（度，相对 H/V 主轴）。 */
  angleToleranceDeg?: number;
  maxPerAxis?: number;
}

/**
 * 轻量 Hough 直线检测：只寻找接近画面 H/V 主轴的强直边（斜边标版的边）。
 * 对灰度做 Sobel 梯度，按梯度方向对齐法向投票，再沿直线投影提取线段端点。
 */
export function detectEdges(photo: TargetPhoto, options: DetectOptions = {}): DetectedEdge[] {
  const {
    gradientThreshold = 0.06,
    minLength = 22,
    angleToleranceDeg = 18,
    maxPerAxis = 14,
  } = options;
  const { gray, width: w, height: h } = photo;

  const gx = new Float32Array(w * h);
  const gy = new Float32Array(w * h);
  const mag = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const tl = gray[i - w - 1], tc = gray[i - w], tr = gray[i - w + 1];
      const ml = gray[i - 1], mr = gray[i + 1];
      const bl = gray[i + w - 1], bc = gray[i + w], br = gray[i + w + 1];
      const sx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const sy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
      gx[i] = sx / 4;
      gy[i] = sy / 4;
      mag[i] = Math.hypot(sx, sy) / 4;
    }
  }

  const tol = angleToleranceDeg * Math.PI / 180;
  // 两个方向族的法向角中心：H 剖面边（边近竖直）法向≈0；V 剖面边（边近水平）法向≈π/2。
  const families: { axis: Axis; center: number }[] = [
    { axis: 'H', center: 0 },
    { axis: 'V', center: Math.PI / 2 },
  ];

  const detected: DetectedEdge[] = [];
  let seq = 0;
  for (const family of families) {
    // θ 采样：相对中心 ±tol，步长 0.5°。
    const step = 0.5 * Math.PI / 180;
    const thetas: number[] = [];
    for (let d = -tol; d <= tol + 1e-9; d += step) {
      let theta = family.center + d;
      if (family.axis === 'V') theta = ((theta % Math.PI) + Math.PI) % Math.PI; // [0,π)
      else theta = ((theta + Math.PI) % (2 * Math.PI)) - Math.PI; // (-π,π]
      thetas.push(theta);
    }
    const rhoMin = -Math.max(w, h);
    const rhoMax = Math.max(w, h);
    const rhoBin = 1; // 1px
    const rhoBins = Math.ceil((rhoMax - rhoMin) / rhoBin) + 1;
    const acc = new Float32Array(thetas.length * rhoBins);
    const votes = new Float32Array(thetas.length * rhoBins);

    const thetaIndex = (theta: number): number => {
      // 找最近采样角
      let best = 0;
      let bestD = Infinity;
      for (let ti = 0; ti < thetas.length; ti++) {
        let d = Math.abs(theta - thetas[ti]);
        d = Math.min(d, Math.PI * 2 - d);
        if (d < bestD) { bestD = d; best = ti; }
      }
      return best;
    };

    for (let y = 2; y < h - 2; y++) {
      for (let x = 2; x < w - 2; x++) {
        const i = y * w + x;
        if (mag[i] < gradientThreshold) continue;
        const gradAngle = Math.atan2(gy[i], gx[i]); // 梯度方向即边法向
        // 法向方向允许 ±π 反向；对齐到本族角度域。
        let na = gradAngle;
        if (family.axis === 'V') na = ((na % Math.PI) + Math.PI) % Math.PI;
        else na = ((na + Math.PI) % (2 * Math.PI)) - Math.PI;
        // 与族中心夹角（考虑 π 反向对 H 族）
        let dAng = Math.abs(na - family.center);
        if (family.axis === 'H') dAng = Math.min(dAng, Math.PI - dAng);
        if (dAng > tol + step) continue;
        const ti = thetaIndex(na);
        const theta = thetas[ti];
        const rho = x * Math.cos(theta) + y * Math.sin(theta);
        const ri = Math.round((rho - rhoMin) / rhoBin);
        if (ri < 0 || ri >= rhoBins) continue;
        const idx = ti * rhoBins + ri;
        acc[idx] += mag[i];
        votes[idx] += 1;
      }
    }

    // 峰值提取（非极大抑制）。
    const peaks: { ti: number; ri: number; score: number }[] = [];
    for (let ti = 0; ti < thetas.length; ti++) {
      for (let ri = 1; ri < rhoBins - 1; ri++) {
        const idx = ti * rhoBins + ri;
        const score = acc[idx];
        if (score < 8 || votes[idx] < 12) continue;
        let isMax = true;
        for (let dti = -1; dti <= 1 && isMax; dti++) {
          for (let dri = -2; dri <= 2; dri++) {
            if (dti === 0 && dri === 0) continue;
            const nti = ti + dti;
            const nri = ri + dri;
            if (nti < 0 || nti >= thetas.length || nri < 0 || nri >= rhoBins) continue;
            if (acc[nti * rhoBins + nri] > score) { isMax = false; break; }
          }
        }
        if (isMax) peaks.push({ ti, ri, score: score * Math.min(1, votes[idx] / 40) });
      }
    }
    peaks.sort((p, q) => q.score - p.score);

    const chosen: typeof peaks = [];
    for (const p of peaks) {
      if (chosen.length >= maxPerAxis) break;
      const theta = thetas[p.ti];
      const rho = rhoMin + p.ri * rhoBin;
      // 与已选直线去重（ρ 接近且 θ 接近）。
      if (chosen.some(c => Math.abs((rhoMin + c.ri * rhoBin) - rho) < 3 && Math.abs(thetas[c.ti] - theta) < 1.5 * Math.PI / 180)) continue;
      chosen.push(p);

      const nx = Math.cos(theta);
      const ny = Math.sin(theta);
      const tx = -Math.sin(theta);
      const ty = Math.cos(theta);
      const qs: number[] = [];
      let gradSum = 0;
      let gradN = 0;
      for (let y = 2; y < h - 2; y++) {
        for (let x = 2; x < w - 2; x++) {
          const i = y * w + x;
          if (mag[i] < gradientThreshold * 0.7) continue;
          const dist = (x * nx + y * ny) - rho;
          if (Math.abs(dist) > 1.6) continue;
          const q = x * tx + y * ty;
          qs.push(q);
          gradSum += mag[i];
          gradN++;
        }
      }
      if (qs.length < minLength * 2) continue;
      qs.sort((a, b) => a - b);
      const qLo = qs[Math.floor(qs.length * 0.06)];
      const qHi = qs[Math.floor(qs.length * 0.94)];
      const lengthPx = qHi - qLo;
      if (lengthPx < minLength) continue;
      const a = { x: rho * nx + qLo * tx, y: rho * ny + qLo * ty };
      const b = { x: rho * nx + qHi * tx, y: rho * ny + qHi * ty };
      const meanGradient = gradN ? gradSum / gradN : 0;
      detected.push({
        id: `det-${family.axis}-${++seq}`,
        axis: family.axis,
        a: { x: Math.round(a.x * 10) / 10, y: Math.round(a.y * 10) / 10 },
        b: { x: Math.round(b.x * 10) / 10, y: Math.round(b.y * 10) / 10 },
        lengthPx: Math.round(lengthPx),
        confidence: clamp01(p.score / (gradN * 0.12 + 1) / 40 + meanGradient / 0.5),
        meanGradient,
        theta,
        rho,
      });
    }
  }
  return detected.sort((p, q) => q.confidence - p.confidence);
}

function clamp01(v: number): number {
  return Math.max(0.05, Math.min(0.99, v));
}

/** 把检测候选转成未标注的 EdgeGroup（默认不纳入，等待用户选择）。 */
export function detectedToGroup(photoId: string, edge: DetectedEdge, index: number): EdgeGroup {
  return {
    id: `g-${photoId}-${edge.id}-${index}`,
    photoId,
    axis: edge.axis,
    a: edge.a,
    b: edge.b,
    trackId: `track-${edge.axis}-${Math.round((edge.a.x + edge.b.x) / 2)}-${Math.round((edge.a.y + edge.b.y) / 2)}`,
    location: '自动检测边',
    condition: '未分组',
    role: 'detected',
    split: 'fit',
    included: false,
    confidence: edge.confidence,
    note: `Hough 置信度 ${(edge.confidence * 100).toFixed(0)}%，长 ${edge.lengthPx}px`,
  };
}

/** 几何匹配：检测边与登记边段是否为同一条（端点/直线距离）。 */
export function matchesSegment(edge: DetectedEdge, g: EdgeGroup, tolerancePx = 8): boolean {
  const mid = (p: Point, q: Point) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  const em = mid(edge.a, edge.b);
  const gm = mid(g.a, g.b);
  if (Math.hypot(em.x - gm.x, em.y - gm.y) > tolerancePx + Math.min(edge.lengthPx, segmentLength(g)) * 0.15) return false;
  return Math.abs(edge.lengthPx - segmentLength(g)) < Math.max(tolerancePx * 2, segmentLength(g) * 0.25);
}

export function segmentLength(g: EdgeGroup): number {
  return Math.hypot(g.b.x - g.a.x, g.b.y - g.a.y);
}
