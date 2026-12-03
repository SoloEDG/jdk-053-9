import { FolderOpen, Images } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { StackCommand } from '../../../shared/commands';
import type { Frame, StackDocument } from '../../../shared/document';
import { demoStack, importStack } from '../model/loadStack';

export function SequencePanel({ stack, dispatch }: { stack: StackDocument; dispatch: (command: StackCommand) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function load(getFrames: () => Promise<Frame[]>) {
    const ticket = ++request.current;
    setBusy(true);
    setError('');
    try {
      const frames = await getFrames();
      if (ticket === request.current) dispatch({ type: 'replace', frames });
    } catch (cause) {
      if (ticket === request.current) {
        setError(cause instanceof Error ? cause.message : '无法读取该序列。');
      }
    } finally {
      if (ticket === request.current) setBusy(false);
    }
  }

  useEffect(() => {
    void load(demoStack);
    return () => { request.current++; };
  }, []);

  return <section className="sequence" aria-labelledby="sequence-title">
    <div className="panel-heading"><Images size={16} /><h2 id="sequence-title">图像序列</h2><span className="count">{stack.frames.length}</span></div>
    <div className="sequence-actions">
      <button className="outlined" type="button" onClick={() => input.current?.click()}><FolderOpen size={15} /> 导入照片</button>
      <input
        ref={input}
        type="file"
        aria-label="导入焦序列"
        hidden
        accept="image/*"
        multiple
        onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          if (files.length) void load(() => importStack(files));
        }}
      />
      <button type="button" onClick={() => void load(demoStack)} className="text-button">示例</button>
    </div>
    {busy && <p role="status" className="panel-message">正在读取照片…</p>}
    {error && <p role="alert" className="panel-message error">{error}</p>}
    <ol className="frames">
      {stack.frames.map((frame, index) => <li key={frame.id}>
        <button type="button" className="frame" aria-pressed={frame.id === stack.activeId} onClick={() => dispatch({ type: 'select', id: frame.id })}>
          <img alt="" src={frame.thumbnail} />
          <span className="frame-info"><span className="frame-name" title={frame.name}>{frame.name}</span>
            <span className="frame-tag"><span>{String(index + 1).padStart(2, '0')}</span>{index === 0 ? '参考帧' : '焦平面'}</span></span>
        </button>
      </li>)}
    </ol>
  </section>;
}
