/** Cola en serie: las tareas se ejecutan una detrás de otra, con una pausa entre ellas. */
export function createQueue(pauseMs: number) {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const result = tail.then(task);
    tail = result.catch(() => undefined).then(() => new Promise((r) => setTimeout(r, pauseMs)));
    return result;
  };
}

/** Límite sencillo de pulsaciones por usuario. */
export function createRateLimit(max: number, windowMs: number, now = Date.now) {
  const hits = new Map<string, number[]>();
  return (key: string): boolean => {
    const recent = (hits.get(key) ?? []).filter((t) => now() - t < windowMs);
    const allowed = recent.length < max;
    if (allowed) recent.push(now());
    hits.set(key, recent);
    if (hits.size > 5000) for (const [k, v] of hits) if (v.every((t) => now() - t >= windowMs)) hits.delete(k);
    return allowed;
  };
}
