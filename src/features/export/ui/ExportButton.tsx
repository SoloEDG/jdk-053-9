import { Download } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { Composite } from '../../../shared/document';
import { encodePng } from '../lib/encodePng';
import { deliverDownload } from '../model/download';

export function ExportButton({ value, sourceName }: { value?: Composite; sourceName?: string }) {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const latest = useRef(value);
  useLayoutEffect(() => {
    latest.current = value;
    setStatus('');
  }, [value]);

  async function exportImage() {
    if (!value || busy) return;
    setBusy(true);
    setStatus('');
    try {
      const blob = await encodePng(value);
      if (latest.current === value) {
        deliverDownload(blob, sourceName ?? 'focus-stack');
        setStatus('PNG 已下载');
      }
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : '导出失败');
    } finally {
      setBusy(false);
    }
  }

  return <div className="export">
    {status && <span role="status" className="export-status">{status}</span>}
    <button type="button" className="primary" disabled={!value?.covered || busy} onClick={() => void exportImage()}><Download size={16} /> {busy ? '正在编码…' : '导出 PNG'}</button>
  </div>;
}
