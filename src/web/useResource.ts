import { useEffect, useState } from "react";
export function useResource<T>(load: (signal: AbortSignal) => Promise<T>, identity: string, interval = 0) {
  const [state, setState] = useState<{ identity: string; data?: T; error?: string; loading: boolean }>({ identity, loading: true });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    let controller: AbortController;
    async function refresh() {
      controller = new AbortController();
      setState(s => ({ identity, data: s.identity === identity ? s.data : undefined, loading: true }));
      try {
        const data = await load(controller.signal);
        if (alive) setState({ identity, data, loading: false });
      } catch (e) {
        if (alive) setState(s => ({ identity, data: s.identity === identity ? s.data : undefined, error: e instanceof Error ? e.message : String(e), loading: false }));
      } finally {
        if (alive && interval) timer = setTimeout(refresh, interval);
      }
    }
    void refresh();
    return () => { alive = false; clearTimeout(timer); controller?.abort(); };
  }, [identity, interval, revision]);
  return { ...(state.identity === identity ? state : { data: undefined, error: undefined, loading: true }), refresh: () => setRevision(v => v + 1) };
}
