import { useCallback, useEffect, useRef, useState } from "react";

export function useApiData<T>(
  loader: () => Promise<T>,
  dependencies: readonly unknown[] = [],
  initialData: T | null = null,
) {
  const [data, setData] = useState<T | null>(initialData);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(initialData === null);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true);
    try {
      const result = await loader();
      if (request !== generation.current) return;
      setData(result);
      setError(null);
    } catch (cause) {
      if (request !== generation.current) return;
      setError(
        cause instanceof Error ? cause.message : "Unable to load this content.",
      );
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, dependencies);
  useEffect(() => {
    void refresh();
    const token = generation;
    return () => { token.current++; };
  }, [refresh]);
  return { data, error, loading, refresh, setData };
}
