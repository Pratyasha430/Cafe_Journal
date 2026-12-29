export interface RetryOptions {
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  signal?: AbortSignal;
  shouldRetry?: (error: unknown, attempt: number) => boolean;
}

export function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  if (error instanceof Error && (error.name === 'AbortError' || error.message === 'Aborted')) {
    return true;
  }
  return false;
}

export function isTransientHttpStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 500 || status === 502 || status === 503 || status === 504;
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, {once: true});
  });
}

/**
 * Retries an async operation with short jittered exponential backoff on transient failures.
 * Never retries AbortError or errors rejected by `shouldRetry`.
 */
export async function retryWithBackoff<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const {
    retries = 2,
    baseDelayMs = 250,
    maxDelayMs = 1500,
    signal,
    shouldRetry = (err: unknown) => !isAbortError(err),
  } = options;

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      if (isAbortError(err) || attempt >= retries || !shouldRetry(err, attempt)) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 120);
      const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt + jitter);
      await sleepWithSignal(delay, signal);
    }
  }
  throw lastError;
}

/**
 * Executes async tasks in bounded parallel batches using Promise.allSettled semantics
 * so one slow or failed request never blocks the rest.
 */
export async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
  signal?: AbortSignal,
): Promise<Array<PromiseSettledResult<R>>> {
  if (items.length === 0) return [];
  const cap = Math.max(1, Math.min(8, Math.floor(concurrency)));
  const results: Array<PromiseSettledResult<R>> = new Array(items.length);
  let cursor = 0;

  async function runWorker(): Promise<void> {
    while (cursor < items.length) {
      if (signal?.aborted) {
        const idx = cursor++;
        results[idx] = {
          status: 'rejected',
          reason: new DOMException('Aborted', 'AbortError'),
        };
        continue;
      }
      const idx = cursor++;
      try {
        const value = await worker(items[idx], idx);
        results[idx] = {status: 'fulfilled', value};
      } catch (reason) {
        results[idx] = {status: 'rejected', reason};
      }
    }
  }

  const workers = Array.from({length: Math.min(cap, items.length)}, () => runWorker());
  await Promise.allSettled(workers);
  return results;
}
