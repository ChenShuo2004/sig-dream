import { setTimeout as delay } from 'node:timers/promises';

const ACTIVE_VIDEO_TASK_STATUSES = new Set(['running', 'processing', 'downloading', 'uploading']);

export function isActiveVideoTaskStatus(status: unknown): boolean {
  return ACTIVE_VIDEO_TASK_STATUSES.has(String(status ?? '').toLowerCase());
}

// Only a recent, explicit running state can extend the wait for a video.
// Do not spend the extra time on an ambiguous submission or a dead connection.
export function mediaPollDelay(elapsedMs: number, timeoutMs: number, lastRunningMs?: number) {
  if (elapsedMs < timeoutMs) return 2500;
  if (lastRunningMs === undefined || elapsedMs - lastRunningMs >= 90_000 || elapsedMs >= 30 * 60_000) return 0;
  return 15_000;
}

// Retry only a temporary refusal before an image task was accepted. The caller
// keeps the original body, account, uploads and idempotency key for both attempts.
export async function submitImageWithRecovery(
  url: string, headers: Record<string, string>, body: string,
  check: () => Promise<void>, signal?: AbortSignal,
  onRetry?: () => void,
) {
  const send = async () => {
    signal?.throwIfAborted();
    await check();
    const deadline = AbortSignal.timeout(90_000);
    return fetch(url, {
      method: 'POST', headers, body,
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    });
  };
  const res = await send();
  if (res.status !== 503 || !headers['Idempotency-Key'] || res.headers.has('Retry-After')) return res;
  const refusal = await res.clone().json().catch(() => null);
  if (refusal?.error !== 'service_unavailable' || refusal.task_id ||
      !/membership entitlement is temporarily unavailable/i.test(String(refusal.message))) return res;
  await res.body?.cancel().catch(() => {});
  onRetry?.();
  await delay(1500, undefined, { signal });
  return send();
}

// A paid task already exists. Never re-submit the generation to recover its bytes.
export async function downloadVideoContent(
  url: string, headers: Record<string, string>, signal?: AbortSignal,
  onRetry?: () => void, attemptMs = 120_000,
  onHttpError?: (res: Response) => Promise<void>,
): Promise<Buffer> {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(attemptMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let status: number | undefined;
    try {
      const res = await fetch(url, { headers, signal: combined });
      status = res.status;
      if (!res.ok) {
        if (onHttpError) await onHttpError(res);
        await res.body?.cancel().catch(() => {});
        throw new Error(`OpenDesign video download HTTP ${status}`);
      }
      const bytes = Buffer.from(await res.arrayBuffer());
      if (!bytes.length) throw new Error('OpenDesign video download empty');
      return bytes;
    } catch (error) {
      signal?.throwIfAborted();
      if (attempt || (status !== undefined && status >= 300 && status < 500)) throw error;
      onRetry?.();
      await delay(500, undefined, { signal });
    }
  }
}
