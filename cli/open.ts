import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { DEFAULT_OPENTV_PORT } from '../shared/ports.ts';
import { readRuntimeState, resolveOpenTvHome, resolveRuntimeStatePath } from '../server/mcp/runtime-state.ts';
import { REPO_ROOT } from '../server/paths.ts';
import { CLI_EXIT, CliError } from './args.ts';
import { CliClient, detectLiveRuntime } from './client.ts';

export type OpenStudioView = 'canvas' | 'projects' | 'assets' | 'plugins' | 'featured' | 'settings' | 'home';

export interface OpenStudioOptions {
  projectId?: string;
  canvasId?: string;
  view?: OpenStudioView;
  web?: boolean;
  openBrowser?: boolean;
  launch?: boolean;
  waitMs?: number;
  env?: NodeJS.ProcessEnv;
}

export interface OpenStudioResult {
  ok: true;
  mode: 'desktop-focus' | 'desktop-launch' | 'in-place-sse' | 'local-web' | 'dsh-panel' | 'url-only';
  studioUrl: string;
  projectId?: string;
  canvasId?: string;
  view: OpenStudioView;
  desktopAppPath?: string;
  serverPid?: number;
  hint?: string;
}

export function buildStudioUrl(
  origin: string,
  opts: { projectId?: string; canvasId?: string; view?: OpenStudioView },
): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  if (opts.projectId) {
    const base = `${cleanOrigin}/projects/${encodeURIComponent(opts.projectId)}/canvas`;
    return opts.canvasId ? `${base}/${encodeURIComponent(opts.canvasId)}` : base;
  }
  const viewPaths: Record<OpenStudioView, string> = {
    home: '/',
    projects: '/projects',
    assets: '/assets',
    plugins: '/plugins',
    featured: '/featured',
    settings: '/settings/providers',
    canvas: '/',
  };
  return `${cleanOrigin}${viewPaths[opts.view ?? 'home'] ?? '/'}`;
}

export async function discoverDesktopAppPath(options: {
  repoRoot?: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  exists?: (candidate: string) => boolean;
} = {}): Promise<string | null> {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const exists = options.exists ?? existsSync;
  const repoRoot = path.resolve(options.repoRoot ?? REPO_ROOT);

  const explicit = env.OPENTV_DESKTOP_APP_PATH?.trim();
  if (explicit && exists(explicit)) return explicit;

  // If CLI runs inside packaged Desktop app-server, derive the enclosing bundle / exe.
  if (platform === 'darwin') {
    const normalized = repoRoot.replaceAll('\\', '/');
    const marker = '.app/Contents/Resources/app-server';
    const idx = normalized.indexOf(marker);
    if (idx !== -1) {
      const appBundle = normalized.slice(0, idx + 4);
      if (exists(appBundle)) return appBundle;
    }
  } else {
    const resourcesMarker = `${path.sep}resources${path.sep}app-server`;
    const idx = repoRoot.toLowerCase().indexOf(resourcesMarker.toLowerCase());
    if (idx !== -1) {
      const installDir = repoRoot.slice(0, idx);
      const exeName = platform === 'win32' ? 'OpenTV.exe' : 'opentv';
      const exePath = path.join(installDir, exeName);
      if (exists(exePath)) return exePath;
    }
  }

  // Check recorded desktopAppPath in ~/.opentv/cli-state.json or runtime.json
  const home = resolveOpenTvHome(env);
  for (const stateFile of [path.join(home, 'cli-state.json'), path.join(home, 'runtime.json')]) {
    if (!exists(stateFile)) continue;
    try {
      const parsed = JSON.parse(await readFile(stateFile, 'utf8')) as { desktopAppPath?: unknown };
      if (typeof parsed.desktopAppPath === 'string' && parsed.desktopAppPath.trim() && exists(parsed.desktopAppPath.trim())) {
        return parsed.desktopAppPath.trim();
      }
    } catch {
      // Ignore corrupt state files
    }
  }

  // Platform default locations
  const candidates =
    platform === 'darwin'
      ? [
          '/Applications/OpenDesign TV.app',
          path.join(os.homedir(), 'Applications', 'OpenDesign TV.app'),
        ]
      : platform === 'win32'
        ? [
            path.join(env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs', 'OpenTV', 'OpenTV.exe'),
            path.join(env.ProgramFiles || 'C:\\Program Files', 'OpenTV', 'OpenTV.exe'),
          ]
        : [
            '/usr/bin/opentv',
            '/opt/OpenDesign TV/opentv',
          ];

  for (const candidate of candidates) {
    if (exists(candidate)) return candidate;
  }
  return null;
}

function buildDesktopLaunchArgs(opts: { projectId?: string; canvasId?: string; view?: OpenStudioView }): string[] {
  const args: string[] = [];
  if (opts.projectId) args.push('--open-project', opts.projectId);
  if (opts.canvasId) args.push('--open-canvas', opts.canvasId);
  if (!opts.projectId && opts.view) args.push('--open-view', opts.view);
  return args;
}

function spawnDesktopDetached(
  desktopAppPath: string,
  launchArgs: string[],
  platform: NodeJS.Platform = process.platform,
): boolean {
  try {
    if (platform === 'darwin' && desktopAppPath.endsWith('.app')) {
      const args = ['-a', desktopAppPath, ...(launchArgs.length > 0 ? ['--args', ...launchArgs] : [])];
      const child = spawn('open', args, { detached: true, stdio: 'ignore' });
      child.on('error', () => {});
      child.unref();
      return true;
    }
    const child = spawn(desktopAppPath, launchArgs, {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

export function openUrlInBrowser(url: string, platform: NodeJS.Platform = process.platform): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const safeUrl = parsed.toString();
    const cmd = platform === 'darwin' ? 'open' : platform === 'win32' ? 'rundll32.exe' : 'xdg-open';
    const args = platform === 'win32' ? ['url.dll,FileProtocolHandler', safeUrl] : [safeUrl];
    const child = spawn(cmd, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

async function spawnDetachedLocalServer(
  env: NodeJS.ProcessEnv,
  waitMs = 15_000,
): Promise<{ origin: string; pid?: number }> {
  const compiled = path.join(REPO_ROOT, 'server', 'index.mjs');
  const entry = existsSync(compiled) ? compiled : path.join(REPO_ROOT, 'server', 'index.ts');
  const args = entry === compiled ? [compiled] : ['--experimental-strip-types', entry];
  const port = Number(env.OPENTV_PORT || env.PORT) || DEFAULT_OPENTV_PORT;

  let spawnError: Error | undefined;
  const child = spawn(process.execPath, args, {
    cwd: REPO_ROOT,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: {
      ...env,
      PORT: String(port),
      HOST: '127.0.0.1',
      OPENTV_WRITE_RUNTIME_STATE: '1',
    },
  });
  child.on('error', (err) => {
    spawnError = err;
  });
  child.unref();

  const deadline = Date.now() + waitMs;
  const fallbackOrigin = `http://127.0.0.1:${port}`;
  while (Date.now() < deadline) {
    if (spawnError) {
      throw new CliError('STUDIO_START_FAILED', `Failed to start local OpenDesign TV server: ${spawnError.message}`, {
        exitCode: CLI_EXIT.ERROR,
      });
    }
    const live = await detectLiveRuntime({ env });
    if (live) return { origin: live.origin, pid: child.pid };
    try {
      const res = await fetch(`${fallbackOrigin}/api/health`, { signal: AbortSignal.timeout(800) });
      if (res.ok) return { origin: fallbackOrigin, pid: child.pid };
    } catch {
      // Retry until ready
    }
    await delay(180);
  }
  throw new CliError(
    'STUDIO_START_TIMEOUT',
    `Local OpenDesign TV server did not become healthy on ${fallbackOrigin} within ${Math.round(waitMs / 1000)}s.`,
    { exitCode: CLI_EXIT.ERROR },
  );
}

export async function openStudioCanvas(
  client: CliClient,
  options: OpenStudioOptions = {},
): Promise<OpenStudioResult> {
  const env = options.env ?? process.env;
  const view: OpenStudioView = options.view ?? (options.projectId ? 'canvas' : 'home');
  const isDshHost = env.OPENTV_HOST === 'dsh';
  const isHeadlessTest = Boolean(env.CI || env.NODE_TEST_CONTEXT);
  const allowLaunch = options.launch !== false && !isHeadlessTest;
  const allowBrowser = options.openBrowser !== false && !isDshHost && !isHeadlessTest;

  // 1. Live Studio already running → use HTTP MCP opentv_open_preview (emits SSE + IPC desktop focus).
  if (client.mode === 'http' && client.origin) {
    const preview = await client.callTool<{
      studioUrl?: string;
      mode?: string;
      activeClients?: number;
      hint?: string;
    }>('opentv_open_preview', {
      ...(options.projectId ? { projectId: options.projectId } : {}),
      ...(options.canvasId ? { canvasId: options.canvasId } : {}),
      view,
      openBrowser: allowBrowser,
    });
    const studioUrl = preview.studioUrl || buildStudioUrl(client.origin, {
      projectId: options.projectId,
      canvasId: options.canvasId,
      view,
    });
    if (isDshHost) {
      return {
        ok: true,
        mode: 'dsh-panel',
        studioUrl,
        ...(options.projectId ? { projectId: options.projectId } : {}),
        ...(options.canvasId ? { canvasId: options.canvasId } : {}),
        view,
        hint: preview.hint || 'Running inside DeepSeek Harness: open the embedded OpenDesign TV panel.',
      };
    }
    const isDesktop = client.runtime?.managedBy === 'desktop-sidecar';
    return {
      ok: true,
      mode: isDesktop ? 'desktop-focus' : (preview.activeClients ?? 0) > 0 ? 'in-place-sse' : 'local-web',
      studioUrl,
      ...(options.projectId ? { projectId: options.projectId } : {}),
      ...(options.canvasId ? { canvasId: options.canvasId } : {}),
      view,
    };
  }

  // 2. DSH without live server → return expected URL & panel hint without spawning external browser.
  if (isDshHost) {
    const fallbackOrigin = `http://127.0.0.1:${Number(env.PORT) || DEFAULT_OPENTV_PORT}`;
    return {
      ok: true,
      mode: 'dsh-panel',
      studioUrl: buildStudioUrl(fallbackOrigin, {
        projectId: options.projectId,
        canvasId: options.canvasId,
        view,
      }),
      ...(options.projectId ? { projectId: options.projectId } : {}),
      ...(options.canvasId ? { canvasId: options.canvasId } : {}),
      view,
      hint: 'Running inside DeepSeek Harness: open the embedded OpenDesign TV right split panel.',
    };
  }

  // 3. No live Studio yet → prefer launching installed Desktop app (unless --web or --no-launch).
  if (!options.web && allowLaunch) {
    const desktopAppPath = await discoverDesktopAppPath({ env });
    if (desktopAppPath) {
      const launchArgs = buildDesktopLaunchArgs({
        projectId: options.projectId,
        canvasId: options.canvasId,
        view,
      });
      const launched = spawnDesktopDetached(desktopAppPath, launchArgs);
      if (launched) {
        const deadline = Date.now() + (options.waitMs ?? 8_000);
        let liveOrigin: string | null = null;
        while (Date.now() < deadline) {
          const live = await detectLiveRuntime({ env });
          if (live) {
            liveOrigin = live.origin;
            break;
          }
          await delay(250);
        }
        const origin = liveOrigin || `http://127.0.0.1:${Number(env.PORT) || DEFAULT_OPENTV_PORT}`;
        return {
          ok: true,
          mode: 'desktop-launch',
          studioUrl: buildStudioUrl(origin, {
            projectId: options.projectId,
            canvasId: options.canvasId,
            view,
          }),
          ...(options.projectId ? { projectId: options.projectId } : {}),
          ...(options.canvasId ? { canvasId: options.canvasId } : {}),
          view,
          desktopAppPath,
        };
      }
    }
  }

  // 4. Web fallback (or --web explicitly requested): spawn detached local server + open browser.
  if (allowLaunch) {
    const started = await spawnDetachedLocalServer(env, options.waitMs ?? 12_000);
    const studioUrl = buildStudioUrl(started.origin, {
      projectId: options.projectId,
      canvasId: options.canvasId,
      view,
    });
    if (allowBrowser) {
      openUrlInBrowser(studioUrl);
    }
    return {
      ok: true,
      mode: 'local-web',
      studioUrl,
      ...(options.projectId ? { projectId: options.projectId } : {}),
      ...(options.canvasId ? { canvasId: options.canvasId } : {}),
      view,
      ...(started.pid ? { serverPid: started.pid } : {}),
    };
  }

  // 5. Headless / --no-launch: return canonical URL only.
  const runtime = await readRuntimeState(resolveRuntimeStatePath(env)).catch(() => null);
  const origin = runtime?.origin || `http://127.0.0.1:${Number(env.OPENTV_PORT || env.PORT) || DEFAULT_OPENTV_PORT}`;
  return {
    ok: true,
    mode: 'url-only',
    studioUrl: buildStudioUrl(origin, {
      projectId: options.projectId,
      canvasId: options.canvasId,
      view,
    }),
    ...(options.projectId ? { projectId: options.projectId } : {}),
    ...(options.canvasId ? { canvasId: options.canvasId } : {}),
    view,
  };
}
