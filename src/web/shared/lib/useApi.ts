import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

/** Loads a GET endpoint; `reload()` refetches. Pass null to skip. Optional polling interval. */
export function useApi<T = any>(path: string | null, opts: { pollMs?: number } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(!!path);
  const seq = useRef(0);

  const load = useCallback(async (quiet = false) => {
    if (!path) { setLoading(false); return; }
    const n = ++seq.current;
    if (!quiet) setLoading(true);
    try {
      const d = await api.get<T>(path);
      if (n === seq.current) { setData(d); setError(null); }
    } catch (e: any) {
      if (n === seq.current) setError(e.message || 'Could not load');
    } finally {
      if (n === seq.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => { setData(null); load(); }, [load]);
  useEffect(() => {
    if (!opts.pollMs || !path) return;
    const t = setInterval(() => load(true), opts.pollMs);
    return () => clearInterval(t);
  }, [opts.pollMs, path, load]);

  const reload = useCallback(() => load(true), [load]);
  return { data, error, loading, reload, setData };
}
