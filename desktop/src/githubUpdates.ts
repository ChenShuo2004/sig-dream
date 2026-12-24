import { createHash } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { access, constants, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { compareVersions } from '../../shared/desktop-version.ts';
import type { DesktopUpdateState } from '../../shared/desktop-updates.ts';

const execFileAsync = promisify(execFile);

export interface GithubReleaseAsset {
  name: string;
  browser_download_url: string;
  size?: number;
}

export interface GithubReleasePayload {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GithubReleaseAsset[];
}

export function normalizeReleaseVersion(tag: string | undefined): string {
  return String(tag ?? '').trim().replace(/^v/i, '');
}

export function selectReleaseAsset(
  assets: readonly GithubReleaseAsset[],
  platform: NodeJS.Platform,
  arch: NodeJS.Architecture,
): { asset: GithubReleaseAsset; canAutoInstall: boolean } | undefined {
  const valid = assets.filter(
    (a) =>
      typeof a?.name === 'string' &&
      typeof a?.browser_download_url === 'string' &&
      /^https:\/\//i.test(a.browser_download_url),
  );
  if (platform === 'darwin') {
    const targetArch = arch === 'arm64' ? 'arm64' : 'x64';
    const zip = valid.find((a) => new RegExp(`-mac-${targetArch}\\.zip$`, 'i').test(a.name));
    if (zip) return { asset: zip, canAutoInstall: true };
    const dmg = valid.find((a) => new RegExp(`-mac-${targetArch}\\.dmg$`, 'i').test(a.name));
    if (dmg) return { asset: dmg, canAutoInstall: false };
    return undefined;
  }
  if (platform === 'win32') {
    const setup = valid.find((a) => /-win-(?:x64|arm64)-setup\.exe$/i.test(a.name));
    if (setup) return { asset: setup, canAutoInstall: true };
    const portable = valid.find((a) => /-win-(?:x64|arm64)-portable\.exe$/i.test(a.name));
    if (portable) return { asset: portable, canAutoInstall: false };
    return undefined;
  }
  if (platform === 'linux') {
    const appImage = valid.find((a) => /\.AppImage$/i.test(a.name));
    if (appImage) return { asset: appImage, canAutoInstall: false };
  }
  return undefined;
}

export function parseSha256Sums(content: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(line);
    if (match) {
      map.set(path.basename(match[2]!.trim()), match[1]!.toLowerCase());
    }
  }
  return map;
}

export interface GithubUpdaterOptions {
  repo?: string;
  currentVersion: string;
  packaged: boolean;
  platform?: NodeJS.Platform;
  arch?: NodeJS.Architecture;
  execPath?: string;
  tempDir?: string;
  onStateChange: (state: DesktopUpdateState) => void;
  stopBeforeInstall: () => Promise<void>;
  quitApp: () => void;
  openPath: (targetPath: string) => Promise<string>;
  openExternal: (url: string) => Promise<void>;
  fetchImpl?: typeof fetch;
  logger?: { info?: (msg: string) => void; warn?: (msg: string) => void; error?: (msg: string) => void };
}

function resolveMacAppBundle(execPath: string): string | undefined {
  const resolved = path.resolve(execPath);
  const idx = resolved.toLowerCase().indexOf('.app/');
  if (idx === -1) return undefined;
  return resolved.slice(0, idx + 4);
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function createGithubReleaseUpdater(opts: GithubUpdaterOptions) {
  const repo = (opts.repo || process.env.SIG_DREAM_UPDATE_REPO || 'ChenShuo2004/sig-dream').trim();
  const platform = opts.platform ?? process.platform;
  const arch = opts.arch ?? process.arch;
  const execPath = opts.execPath ?? process.execPath;
  const fetchFn = opts.fetchImpl ?? fetch;
  const baseTemp = opts.tempDir ?? path.join(os.tmpdir(), 'sig-dream-updates');

  let state: DesktopUpdateState = {
    status: 'idle',
    currentVersion: opts.currentVersion,
  };
  let selectedAsset: GithubReleaseAsset | undefined;
  let checksumsUrl: string | undefined;
  let downloadedFilePath: string | undefined;
  let stagedMacAppPath: string | undefined;
  let inFlightCheck: Promise<DesktopUpdateState> | undefined;
  let inFlightDownload: Promise<DesktopUpdateState> | undefined;

  const emit = (patch: Partial<DesktopUpdateState>) => {
    state = { ...state, ...patch };
    opts.onStateChange(state);
    return state;
  };

  async function fetchLatestReleaseViaWeb(): Promise<GithubReleasePayload | undefined> {
    const latestRes = await fetchFn(`https://github.com/${repo}/releases/latest`, {
      redirect: 'follow',
      headers: { 'User-Agent': `sig-dream/${opts.currentVersion}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (latestRes.status === 404) return undefined;
    if (!latestRes.ok) {
      throw new Error(`检查更新失败（Web HTTP ${latestRes.status}）`);
    }
    const finalUrl = latestRes.url || '';
    const tagMatch = /\/releases\/tag\/([^/?#]+)/i.exec(finalUrl);
    if (!tagMatch) return undefined;
    const tag = decodeURIComponent(tagMatch[1]!);

    const assetsRes = await fetchFn(
      `https://github.com/${repo}/releases/expanded_assets/${encodeURIComponent(tag)}`,
      {
        headers: { 'User-Agent': `sig-dream/${opts.currentVersion}` },
        signal: AbortSignal.timeout(15_000),
      },
    );
    const assets: GithubReleaseAsset[] = [];
    if (assetsRes.ok) {
      const html = await assetsRes.text();
      const seen = new Set<string>();
      const hrefRe = new RegExp(
        `href="(\\/${repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\/releases\\/download\\/[^"]+)"`,
        'gi',
      );
      let m: RegExpExecArray | null;
      while ((m = hrefRe.exec(html)) !== null) {
        const relPath = m[1]!;
        const fullUrl = `https://github.com${relPath}`;
        const rawName = relPath.split('/').pop() || '';
        const name = decodeURIComponent(rawName);
        if (name && !seen.has(name)) {
          seen.add(name);
          assets.push({ name, browser_download_url: fullUrl });
        }
      }
    }
    return {
      tag_name: tag,
      name: `sig-dream ${tag}`,
      html_url: `https://github.com/${repo}/releases/tag/${encodeURIComponent(tag)}`,
      assets,
    };
  }

  async function fetchLatestRelease(): Promise<GithubReleasePayload | undefined> {
    const res = await fetchFn(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `sig-dream/${opts.currentVersion}`,
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 404) return undefined;
    if (res.ok) {
      return (await res.json()) as GithubReleasePayload;
    }
    // Unauthenticated GitHub API requests on shared/proxy IPs frequently hit 403/429 rate limits;
    // fall back to github.com/releases/latest + expanded_assets which has no API quota limit.
    if (res.status === 403 || res.status === 429) {
      opts.logger?.warn?.(`GitHub API rate-limited (HTTP ${res.status}); falling back to web release page.`);
      return fetchLatestReleaseViaWeb();
    }
    throw new Error(`检查更新失败（HTTP ${res.status}）`);
  }

  async function check(): Promise<DesktopUpdateState> {
    if (inFlightCheck) return inFlightCheck;
    if (state.status === 'downloading' || state.status === 'installing') return state;
    inFlightCheck = (async () => {
      emit({ status: 'checking', error: undefined });
      try {
        const release = await fetchLatestRelease();
        if (!release) {
          return emit({
            status: 'up-to-date',
            checkedAt: new Date().toISOString(),
          });
        }
        const latest = normalizeReleaseVersion(release.tag_name);
        if (!latest || release.draft || release.prerelease) {
          return emit({
            status: 'up-to-date',
            checkedAt: new Date().toISOString(),
          });
        }
        const cmp = compareVersions(opts.currentVersion, latest);
        if (cmp >= 0) {
          selectedAsset = undefined;
          checksumsUrl = undefined;
          return emit({
            status: 'up-to-date',
            latestVersion: latest,
            releaseName: release.name || `v${latest}`,
            releaseUrl: release.html_url || `https://github.com/${repo}/releases/latest`,
            checkedAt: new Date().toISOString(),
            error: undefined,
          });
        }
        const assets = Array.isArray(release.assets) ? release.assets : [];
        const picked = selectReleaseAsset(assets, platform, arch);
        const sums = assets.find((a) => /^SHA256SUMS\.txt$/i.test(a.name));
        selectedAsset = picked?.asset;
        checksumsUrl = sums?.browser_download_url;
        const readySameVersion =
          state.latestVersion === latest &&
          Boolean(downloadedFilePath) &&
          (platform !== 'darwin' || !picked?.canAutoInstall || Boolean(stagedMacAppPath));
        return emit({
          status: readySameVersion ? 'ready' : 'available',
          latestVersion: latest,
          releaseName: release.name || `sig-dream v${latest}`,
          releaseNotes: (release.body || '').trim().slice(0, 4000),
          releaseUrl: release.html_url || `https://github.com/${repo}/releases/tag/v${latest}`,
          assetName: picked?.asset.name,
          totalBytes: picked?.asset.size,
          canAutoInstall: Boolean(opts.packaged && picked?.canAutoInstall),
          checkedAt: new Date().toISOString(),
          error: undefined,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        opts.logger?.warn?.(`GitHub update check failed: ${message}`);
        return emit({
          status: 'error',
          checkedAt: new Date().toISOString(),
          error: message,
        });
      } finally {
        inFlightCheck = undefined;
      }
    })();
    return inFlightCheck;
  }

  async function download(): Promise<DesktopUpdateState> {
    if (inFlightDownload) return inFlightDownload;
    if (!selectedAsset || !state.latestVersion) {
      const checked = await check();
      if (checked.status !== 'available' && checked.status !== 'ready') return checked;
    }
    if (!selectedAsset || !state.latestVersion) {
      if (state.releaseUrl) {
        await opts.openExternal(state.releaseUrl);
      }
      return state;
    }

    const asset = selectedAsset;
    const version = state.latestVersion;
    inFlightDownload = (async () => {
      emit({
        status: 'downloading',
        downloadPercent: 0,
        transferredBytes: 0,
        totalBytes: asset.size,
        error: undefined,
      });
      try {
        const versionDir = path.join(baseTemp, version);
        await rm(versionDir, { recursive: true, force: true });
        await mkdir(versionDir, { recursive: true });
        const targetFile = path.join(versionDir, asset.name);

        let expectedSha256: string | undefined;
        if (checksumsUrl) {
          try {
            const sumsRes = await fetchFn(checksumsUrl, {
              headers: { 'User-Agent': `sig-dream/${opts.currentVersion}` },
              signal: AbortSignal.timeout(15_000),
            });
            if (sumsRes.ok) {
              expectedSha256 = parseSha256Sums(await sumsRes.text()).get(asset.name);
            }
          } catch {
            /* optional checksum lookup */
          }
        }

        const res = await fetchFn(asset.browser_download_url, {
          headers: { 'User-Agent': `sig-dream/${opts.currentVersion}` },
          signal: AbortSignal.timeout(15 * 60_000),
        });
        if (!res.ok || !res.body) {
          throw new Error(`下载更新包失败（HTTP ${res.status}）`);
        }

        const total = Number(res.headers.get('content-length')) || asset.size || 0;
        const hash = createHash('sha256');
        const out = createWriteStream(targetFile);
        const reader = res.body.getReader();
        let transferred = 0;
        let lastEmitAt = 0;

        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            hash.update(value);
            if (!out.write(value)) {
              await new Promise<void>((resolve, reject) => {
                out.once('drain', resolve);
                out.once('error', reject);
              });
            }
            transferred += value.byteLength;
            const now = Date.now();
            if (now - lastEmitAt >= 200 || (total > 0 && transferred >= total)) {
              lastEmitAt = now;
              const pct = total > 0 ? Math.min(99, Math.round((transferred / total) * 100)) : undefined;
              emit({
                status: 'downloading',
                transferredBytes: transferred,
                totalBytes: total || undefined,
                downloadPercent: pct,
              });
            }
          }
          await new Promise<void>((resolve, reject) => {
            out.end(() => resolve());
            out.once('error', reject);
          });
        } catch (err) {
          out.destroy();
          throw err;
        }

        const actualSha256 = hash.digest('hex').toLowerCase();
        if (expectedSha256 && actualSha256 !== expectedSha256) {
          throw new Error('更新包 SHA-256 校验失败，已中止安装，请重试。');
        }

        downloadedFilePath = targetFile;
        stagedMacAppPath = undefined;

        if (platform === 'darwin' && asset.name.toLowerCase().endsWith('.zip')) {
          const extractDir = path.join(versionDir, 'extracted');
          await mkdir(extractDir, { recursive: true });
          await execFileAsync('/usr/bin/ditto', ['-xk', targetFile, extractDir], { timeout: 180_000 });
          const entries = await readdir(extractDir);
          const appName = entries.find((entry) => entry.toLowerCase().endsWith('.app'));
          if (!appName) {
            throw new Error('更新包内未找到 .app 应用目录');
          }
          const candidateApp = path.join(extractDir, appName);
          await stat(path.join(candidateApp, 'Contents', 'Info.plist'));
          stagedMacAppPath = candidateApp;
        }

        return emit({
          status: 'ready',
          downloadPercent: 100,
          transferredBytes: transferred,
          totalBytes: total || transferred,
          error: undefined,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        opts.logger?.error?.(`GitHub update download failed: ${message}`);
        return emit({
          status: 'error',
          error: message,
        });
      } finally {
        inFlightDownload = undefined;
      }
    })();
    return inFlightDownload;
  }

  async function install(): Promise<DesktopUpdateState> {
    if (!downloadedFilePath) {
      const dl = await download();
      if (dl.status !== 'ready') return dl;
    }
    if (!downloadedFilePath) return state;

    emit({ status: 'installing', error: undefined });
    try {
      if (platform === 'darwin' && opts.packaged && stagedMacAppPath) {
        const currentBundle = resolveMacAppBundle(execPath);
        const parentDir = currentBundle ? path.dirname(currentBundle) : undefined;
        let writable = false;
        if (currentBundle && parentDir) {
          try {
            await access(parentDir, constants.W_OK);
            writable = !currentBundle.startsWith('/Volumes/');
          } catch {
            writable = false;
          }
        }
        if (writable && currentBundle) {
          const backupBundle = `${currentBundle}.bak-${Date.now()}`;
          const scriptPath = path.join(path.dirname(downloadedFilePath), 'apply-update.sh');
          const script = [
            '#!/bin/sh',
            'set -e',
            `PID=${process.pid}`,
            `TARGET=${shellQuote(currentBundle)}`,
            `STAGED=${shellQuote(stagedMacAppPath)}`,
            `BACKUP=${shellQuote(backupBundle)}`,
            'i=0',
            'while kill -0 "$PID" 2>/dev/null && [ $i -lt 120 ]; do',
            '  sleep 0.25',
            '  i=$((i + 1))',
            'done',
            'rm -rf "$BACKUP"',
            'mv "$TARGET" "$BACKUP"',
            'if mv "$STAGED" "$TARGET"; then',
            '  xattr -dr com.apple.quarantine "$TARGET" 2>/dev/null || true',
            '  rm -rf "$BACKUP"',
            'else',
            '  mv "$BACKUP" "$TARGET" 2>/dev/null || true',
            '  exit 1',
            'fi',
            'open -a "$TARGET"',
          ].join('\n');
          await writeFile(scriptPath, script, { mode: 0o700 });
          await opts.stopBeforeInstall();
          const child = spawn('/bin/sh', [scriptPath], {
            detached: true,
            stdio: 'ignore',
          });
          child.unref();
          opts.quitApp();
          return state;
        }
        await opts.openPath(downloadedFilePath);
        return emit({ status: 'ready' });
      }

      if (platform === 'win32' && opts.packaged && downloadedFilePath.toLowerCase().endsWith('.exe')) {
        await opts.stopBeforeInstall();
        const child = spawn(downloadedFilePath, [], {
          detached: true,
          stdio: 'ignore',
          windowsHide: false,
        });
        child.unref();
        opts.quitApp();
        return state;
      }

      await opts.openPath(downloadedFilePath);
      return emit({ status: 'ready' });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      opts.logger?.error?.(`GitHub update install failed: ${message}`);
      return emit({ status: 'error', error: message });
    }
  }

  async function openReleasePage(): Promise<void> {
    const target = state.releaseUrl || `https://github.com/${repo}/releases/latest`;
    await opts.openExternal(target);
  }

  let startupTimer: ReturnType<typeof setTimeout> | undefined;
  let periodicTimer: ReturnType<typeof setInterval> | undefined;

  function start(): () => void {
    startupTimer = setTimeout(() => {
      void check();
    }, 10_000);
    startupTimer.unref?.();
    periodicTimer = setInterval(() => {
      void check();
    }, 4 * 60 * 60 * 1000);
    periodicTimer.unref?.();
    return () => {
      clearTimeout(startupTimer);
      clearInterval(periodicTimer);
    };
  }

  return {
    getState: () => state,
    check,
    download,
    install,
    openReleasePage,
    start,
  };
}
