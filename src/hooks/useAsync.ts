import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../utils/api";

/** Load JSON from the API with loading / error / reload state. Pass null to skip. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const seq = useRef(0);

  const load = useCallback(async (quiet = false) => {
    if (!path) { setLoading(false); return; }
    const id = ++seq.current;
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const d = await api<T>(path);
      if (id === seq.current) setData(d);
    } catch (e) {
      if (id === seq.current) setError(e as Error);
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => { void load(); }, [load]);
  // Voice commands (and other writers) broadcast this so open views stay current.
  useEffect(() => {
    const onChange = () => void load(true);
    window.addEventListener("vipani:data-changed", onChange);
    return () => window.removeEventListener("vipani:data-changed", onChange);
  }, [load]);

  return { data, error, loading, reload: () => load(true), setData };
}
