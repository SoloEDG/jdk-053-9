import { useEffect, useState } from 'react';
import { useAcceptance } from './model/useAcceptance';
import { SetupPanel } from './ui/SetupPanel';
import { ResultPanel } from './ui/ResultPanel';
import { EvidencePanel } from './ui/EvidencePanel';
import { TargetCanvas, type CanvasTool } from './ui/TargetCanvas';

export function AcceptanceView() {
  const api = useAcceptance();
  const [tool, setTool] = useState<CanvasTool>('select');

  // 首次进入验收台自动载入带实长的示例标版（可用左侧按钮重新载入/导入自己的照片）。
  useEffect(() => {
    if (api.photos.length === 0 && !api.loadingDemo) void api.loadDemo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="acc-workspace">
      <SetupPanel api={api} tool={tool} setTool={setTool} />
      <main className="acc-center">
        <div className="acc-canvas-toolbar">
          <div className="acc-toolbar-title" title={api.activePhoto?.name}>
            {api.activePhoto ? api.activePhoto.name : '斜边标版画布'}
          </div>
          <div className="acc-toolbar-meta mono">
            {api.photos.length} 张照片 · {api.groups.length} 边组 · {api.report ? `${Object.keys(api.report.measurements).length} 条已测量` : '等待数据'}
          </div>
        </div>
        <TargetCanvas
          photo={api.activePhoto}
          groups={api.groups}
          candidates={api.activePhoto ? api.candidates[api.activePhoto.id] ?? [] : []}
          showCandidates={api.showCandidates}
          selectedGroupId={api.selectedGroupId}
          tool={tool}
          onSelectGroup={id => { api.setSelectedGroupId(id); setTool('select'); }}
          onAddSegment={(photoId, a, b) => api.addManualSegment(photoId, a, b)}
          onMeasureScale={(a, b) => api.measureScaleBar(a, b)}
          onAddCandidate={(photoId, edge) => api.addDetectedEdge(photoId, edge)}
        />
        <EvidencePanel api={api} />
      </main>
      <ResultPanel api={api} />
    </div>
  );
}
