import { useMemo, useState } from 'react';
import type { Calibration, EdgeGroup, TargetPhoto } from '../model/types';
import { EMPTY_CALIBRATION } from '../model/types';
import { runAcceptance } from '../lib/analysis';
import { detectEdges, detectedToGroup, type DetectedEdge } from '../lib/detectEdges';
import { photoFromRaster } from '../lib/raster';
import { decodeFrame } from '../../sequence/lib/decodeFrame';
import { importStack } from '../../sequence/model/loadStack';
import type { Point } from '../../../shared/document';

const DEMO_MANIFEST_URL = `${import.meta.env.BASE_URL}acceptance/target-manifest.json`;

interface DemoManifest {
  calibration: Calibration;
  photos: { id: string; file: string; name: string; focus: string; focusIndex: number; shift?: Point }[];
  edges: EdgeGroup[];
}

export function useAcceptance() {
  const [photos, setPhotos] = useState<TargetPhoto[]>([]);
  const [groups, setGroups] = useState<EdgeGroup[]>([]);
  const [calibration, setCalibration] = useState<Calibration>(EMPTY_CALIBRATION);
  const [activePhotoId, setActivePhotoId] = useState<string | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [radius, setRadius] = useState(10);
  const [showCandidates, setShowCandidates] = useState(true);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scaleLengthUm, setScaleLengthUm] = useState(100);

  const report = useMemo(
    () => (photos.length > 0 && groups.length > 0
      ? runAcceptance(photos, groups, calibration, { radius, groupBootstraps: 48, poolBootstraps: 96 })
      : null),
    [photos, groups, calibration, radius],
  );

  /** 每张照片的自动检测候选（仅依赖照片）。 */
  const candidates = useMemo(() => {
    const out: Record<string, DetectedEdge[]> = {};
    for (const photo of photos) {
      try {
        out[photo.id] = detectEdges(photo, { minLength: 20, maxPerAxis: 12 });
      } catch {
        out[photo.id] = [];
      }
    }
    return out;
  }, [photos]);

  const activePhoto = photos.find(p => p.id === activePhotoId) ?? photos[0] ?? null;

  async function loadDemo() {
    setLoadingDemo(true);
    setError(null);
    try {
      const manifest = await fetch(DEMO_MANIFEST_URL).then(r => {
        if (!r.ok) throw Error('无法加载验收示例清单。');
        return r.json() as Promise<DemoManifest>;
      });
      const loaded: TargetPhoto[] = [];
      for (const p of manifest.photos) {
        const response = await fetch(`${import.meta.env.BASE_URL}acceptance/${p.file}`);
        if (!response.ok) throw Error(`无法加载 ${p.file}`);
        const blob = await response.blob();
        const frame = await decodeFrame(blob, p.name, 48_000_000);
        loaded.push(photoFromRaster(p.id, p.name, p.focus, p.focusIndex, frame.pixels, frame.width, frame.height, p.shift));
      }
      setPhotos(loaded);
      setCalibration({ ...EMPTY_CALIBRATION, ...manifest.calibration });
      setScaleLengthUm(manifest.calibration.scaleBarUm ?? 100);
      setGroups(manifest.edges.map(e => ({ ...e })));
      setActivePhotoId(loaded[0]?.id ?? null);
      setSelectedGroupId(manifest.edges[0]?.id ?? null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingDemo(false);
    }
  }

  async function importFiles(files: File[]) {
    if (!files.length) return;
    setImporting(true);
    setError(null);
    try {
      const frames = await importStack(files);
      const loaded = frames.map((frame, i) => photoFromRaster(
        frame.id, frame.name, `导入照片 ${i + 1}`, photos.length + i, frame.pixels, frame.width, frame.height,
      ));
      setPhotos(prev => [...prev, ...loaded]);
      setActivePhotoId(loaded[0]?.id ?? null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setImporting(false);
    }
  }

  function updateCalibration(patch: Partial<Calibration>) {
    setCalibration(prev => ({ ...prev, ...patch }));
  }

  function measureScaleBar(a: Point, b: Point) {
    const px = Math.hypot(b.x - a.x, b.y - a.y);
    if (px < 5) return;
    setCalibration(prev => ({
      ...prev,
      scaleBarPx: Math.round(px * 10) / 10,
      scaleBarUm: scaleLengthUm,
      micrometersPerPixel: scaleLengthUm / px,
    }));
  }

  function toggleGroup(id: string) {
    setGroups(prev => prev.map(g => (g.id === id ? { ...g, included: !g.included } : g)));
  }

  function setGroupAxis(id: string, axis: EdgeGroup['axis']) {
    setGroups(prev => prev.map(g => (g.id === id ? { ...g, axis } : g)));
  }

  function removeGroup(id: string) {
    setGroups(prev => prev.filter(g => g.id !== id));
    setSelectedGroupId(prev => (prev === id ? null : prev));
  }

  function addDetectedEdge(photoId: string, edge: DetectedEdge) {
    const group = detectedToGroup(photoId, edge, groups.length + 1);
    const added: EdgeGroup = { ...group, id: `g-det-${Date.now()}`, included: true, condition: '自动检测·待核对' };
    setGroups(prev => [...prev, added]);
    setSelectedGroupId(added.id);
    setActivePhotoId(photoId);
  }

  function addManualSegment(photoId: string, a: Point, b: Point) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 10) return;
    const axis: EdgeGroup['axis'] = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? 'V' : 'H';
    const group: EdgeGroup = {
      id: `g-manual-${Date.now()}`,
      photoId, axis, a, b,
      trackId: `manual-${Date.now()}`,
      location: '手工框选边',
      condition: '手工选择·同条件组',
      role: 'manual',
      split: 'fit',
      included: true,
      note: `手工边段长 ${length.toFixed(0)}px`,
    };
    setGroups(prev => [...prev, group]);
    setSelectedGroupId(group.id);
  }

  function toggleTrapInclusion() {
    const trap = groups.filter(g => g.role === 'nearby-long');
    const allIn = trap.length > 0 && trap.every(g => g.included);
    setGroups(prev => prev.map(g => (g.role === 'nearby-long' ? { ...g, included: !allIn } : g)));
  }

  return {
    photos, groups, setGroups, calibration, updateCalibration,
    activePhoto, activePhotoId, setActivePhotoId,
    selectedGroupId, setSelectedGroupId,
    radius, setRadius, showCandidates, setShowCandidates,
    candidates, report, error, loadingDemo, importing,
    scaleLengthUm, setScaleLengthUm,
    loadDemo, importFiles, measureScaleBar,
    toggleGroup, setGroupAxis, removeGroup, addDetectedEdge, addManualSegment, toggleTrapInclusion,
  };
}

export type AcceptanceApi = ReturnType<typeof useAcceptance>;
