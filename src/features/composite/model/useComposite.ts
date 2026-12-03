import { useEffect, useRef, useState } from 'react';
import type { Composite, StackDocument } from '../../../shared/document';
import type { CompositeRequest, CompositeResponse } from './composite.worker';

type Inputs = Pick<StackDocument, 'frames' | 'offsets' | 'regions'>;
type Result = Inputs & { value: Composite };

export function useComposite({ frames, offsets, regions }: Inputs) {
  const worker = useRef<Worker>(null);
  const revision = useRef(0);
  const [result, setResult] = useState<Result>();
  const [failure, setFailure] = useState<{ frames: Inputs['frames']; message: string }>();
  useEffect(() => {
    if (!frames.length) return;
    const engine = new Worker(new URL('./composite.worker.ts', import.meta.url), { type: 'module' });
    worker.current = engine;
    engine.postMessage({ type: 'frames', frames } satisfies CompositeRequest);
    function onError(event: ErrorEvent) {
      setFailure({ frames, message: event.message || '合成线程无法运行。' });
    }
    engine.addEventListener('error', onError);
    return () => {
      worker.current = null;
      engine.terminate();
    };
  }, [frames]);

  useEffect(() => {
    const engine = worker.current;
    if (!engine) return;
    const current = ++revision.current;
    function onResult(event: MessageEvent<CompositeResponse>) {
      if ('error' in event.data) {
        setFailure({ frames, message: event.data.error });
      } else if (event.data.revision === current) {
        setFailure(undefined);
        setResult({ frames, offsets, regions, value: event.data.value });
      }
    }
    engine.addEventListener('message', onResult);
    const timer = window.setTimeout(() => {
      engine.postMessage({ type: 'render', revision: current, offsets, regions } satisfies CompositeRequest);
    }, 38);
    return () => {
      window.clearTimeout(timer);
      engine.removeEventListener('message', onResult);
    };
  }, [frames, offsets, regions]);

  const current = result?.frames === frames && result.offsets === offsets && result.regions === regions;
  return {
    value: current ? result.value : undefined,
    previous: result?.frames === frames ? result.value : undefined,
    pending: !!frames.length && !current && failure?.frames !== frames,
    error: failure?.frames === frames ? failure.message : undefined,
  };
}
