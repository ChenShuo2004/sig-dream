import http from 'node:http';
import { endpoints } from '../../shared/api-environment.ts';
import { mergeProxyAwareEnv, proxyUrl, resolveSystemProxyEnv } from './proxy-env.ts';

export type ResolveProxy = (url: string) => Promise<string>;

// A PAC decision is a startup snapshot for the active API environment. Never
// download or evaluate scripts here. Electron returns an ordered fallback list.
async function resolveRoute(url: string, resolveProxy: ResolveProxy, timeoutMs: number) {
  let timer: NodeJS.Timeout | undefined;
  try {
    const result = await Promise.race([
      resolveProxy(url),
      new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), timeoutMs); }),
    ]);
    if (!result) return undefined;
    for (const entry of result.split(';').map(part => part.trim())) {
      if (/^DIRECT$/i.test(entry)) return null;
      const match = entry.match(/^(PROXY|HTTP|HTTPS)\s+(\S+)$/i);
      if (match) {
        const proxy = proxyUrl(match[2], match[1].toUpperCase() === 'HTTPS' ? 'https' : 'http');
        if (proxy) return proxy;
      }
    }
    return null;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

export async function sidecarNetworkEnv(
  env: NodeJS.ProcessEnv,
  resolveProxy?: ResolveProxy,
  readSystem = resolveSystemProxyEnv,
  timeoutMs = 2000,
): Promise<NodeJS.ProcessEnv> {
  let system: NodeJS.ProcessEnv = {};
  if (env.OPENTV_NO_SYSTEM_PROXY !== '1') {
    const [fixed, httpRoute, httpsRoute] = await Promise.all([
      readSystem(),
      resolveProxy && resolveRoute(endpoints.api.replace(/^https:/, 'http:'), resolveProxy, timeoutMs),
      resolveProxy && resolveRoute(endpoints.api, resolveProxy, timeoutMs),
    ]);
    system = { ...fixed };
    // DIRECT wins over stale manual settings. Only a timeout or error falls
    // back to the OS settings. Undici also uses HTTP_PROXY for HTTPS when
    // HTTPS_PROXY is absent, so don't export an HTTP-only route over DIRECT.
    if (httpRoute !== undefined) system.HTTP_PROXY = httpRoute ?? undefined;
    if (httpsRoute !== undefined) system.HTTPS_PROXY = httpsRoute ?? undefined;
    if (httpsRoute === null) delete system.HTTP_PROXY;
  }
  const merged = mergeProxyAwareEnv(process.platform, system, env);
  merged.NODE_USE_ENV_PROXY ??= '1';
  merged.NODE_USE_SYSTEM_CA = env.OPENTV_NO_SYSTEM_CA === '1' ? '0' : env.NODE_USE_SYSTEM_CA ?? '1';
  return merged;
}

// The parent may itself have started with NODE_USE_ENV_PROXY and no bypass.
// A one-off agent keeps managed health checks off its global proxy dispatcher.
export async function checkServerHealth(origin: string, pid?: number): Promise<boolean> {
  try {
    const url = new URL(`${origin}/api/health?media=0`);
    const signal = AbortSignal.timeout(2500);
    if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
      // Only an unmanaged development API can be remote.
      if (pid !== undefined) return false;
      const response = await fetch(url, { signal, cache: 'no-store' });
      await response.body?.cancel();
      return response.ok;
    }
    return await new Promise<boolean>((resolve, reject) => {
      http.get(url, { agent: false, signal }, response => {
        response.on('error', reject);
        const ok = response.statusCode !== undefined && response.statusCode >= 200 && response.statusCode < 300;
        if (!ok || pid === undefined) {
          response.resume();
          return resolve(ok);
        }
        // A different process may have claimed the port between bind and spawn.
        let body = '';
        response.setEncoding('utf8');
        response.on('data', chunk => {
          body += chunk;
          if (body.length > 64 * 1024) {
            resolve(false);
            response.destroy();
          }
        });
        response.on('end', () => {
          try {
            const status = JSON.parse(body);
            resolve(status?.ok === true && status.pid === pid);
          } catch {
            resolve(false);
          }
        });
      }).on('error', reject);
    });
  } catch {
    return false;
  }
}
