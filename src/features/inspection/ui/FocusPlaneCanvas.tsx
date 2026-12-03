import { useEffect, useMemo, useRef } from 'react';
import type { Frame, Point } from '../../../shared/document';
import { rasterCanvas } from '../../../shared/rasterCanvas';
import { drawFocusPlane, type InspectionMode } from '../lib/drawFocusPlane';

export function FocusPlaneCanvas({ reference, active, offset, mode }: {
  reference: Frame; active: Frame; offset: Point; mode: InspectionMode;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const referenceImage = useMemo(() => rasterCanvas(reference), [reference]);
  const activeImage = useMemo(() => active.id === reference.id ? referenceImage : rasterCanvas(active), [active, reference, referenceImage]);

  useEffect(() => {
    drawFocusPlane(ref.current!, reference, active, activeImage, referenceImage, offset, mode);
  }, [reference, active, activeImage, referenceImage, offset, mode]);

  return <canvas ref={ref} aria-label="焦平面画布" />;
}
