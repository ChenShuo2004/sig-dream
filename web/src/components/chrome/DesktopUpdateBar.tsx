import { useEffect, useState } from 'react';
import { Button } from 'open-design-ui/button';
import type { DesktopUpdateState } from '@shared/desktop-updates';
import { appUpdates, getHost } from '../../host';
import { useAppStore } from '../../store/useAppStore';

export function useDesktopUpdateState(): {
  supported: boolean;
  state: DesktopUpdateState | null;
  check: () => Promise<void>;
  download: () => Promise<void>;
  install: () => Promise<void>;
  openRelease: () => Promise<void>;
} {
  const host = getHost();
  const supported = host.surface === 'desktop' && host.available(appUpdates);
  const [state, setState] = useState<DesktopUpdateState | null>(null);

  useEffect(() => {
    if (!supported) return;
    let active = true;
    void host.invoke<DesktopUpdateState>(appUpdates, 'getState').then((res) => {
      if (active && res.ok && res.data) setState(res.data);
    });
    const unsub = host.subscribe(appUpdates, 'state', (next) => {
      if (active && next && typeof next === 'object') {
        setState(next as DesktopUpdateState);
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [host, supported]);

  const check = async () => {
    if (!supported) return;
    await host.invoke(appUpdates, 'checkForUpdates');
  };

  const download = async () => {
    if (!supported) return;
    const res = await host.invoke<DesktopUpdateState>(appUpdates, 'downloadUpdate');
    if (res.ok && res.data) setState(res.data);
  };

  const install = async () => {
    if (!supported) return;
    const res = await host.invoke<DesktopUpdateState>(appUpdates, 'installUpdate');
    if (res.ok && res.data) setState(res.data);
  };

  const openRelease = async () => {
    if (!supported) return;
    await host.invoke(appUpdates, 'openReleasePage');
  };

  return { supported, state, check, download, install, openRelease };
}

export function DesktopUpdatePill() {
  const locale = useAppStore((s) => s.locale);
  const isZh = locale === 'zh-CN';
  const { supported, state, download, install, openRelease } = useDesktopUpdateState();

  if (!supported || !state) return null;
  if (
    state.status !== 'available' &&
    state.status !== 'downloading' &&
    state.status !== 'ready' &&
    state.status !== 'installing'
  ) {
    return null;
  }

  const ver = state.latestVersion ? `v${state.latestVersion}` : '';

  if (state.status === 'downloading') {
    const pct = typeof state.downloadPercent === 'number' ? ` ${state.downloadPercent}%` : '…';
    return (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled
        title={isZh ? `正在下载 sig-dream ${ver}` : `Downloading sig-dream ${ver}`}
        style={{ height: 24, padding: '0 10px', fontSize: 12 }}
      >
        {isZh ? `更新下载中${pct}` : `Updating${pct}`}
      </Button>
    );
  }

  if (state.status === 'installing') {
    return (
      <Button
        type="button"
        variant="primary"
        size="sm"
        disabled
        style={{ height: 24, padding: '0 10px', fontSize: 12 }}
      >
        {isZh ? '正在重启更新…' : 'Installing…'}
      </Button>
    );
  }

  if (state.status === 'ready') {
    return (
      <Button
        type="button"
        variant="primary"
        size="sm"
        onClick={() => void install()}
        title={isZh ? `点击立即重启并更新到 ${ver}` : `Restart and install ${ver}`}
        style={{ height: 24, padding: '0 10px', fontSize: 12 }}
      >
        {isZh ? `重启并更新 ${ver}` : `Restart to update ${ver}`}
      </Button>
    );
  }

  return (
    <Button
      type="button"
      variant="primary"
      size="sm"
      onClick={() => {
        if (state.assetName) void download();
        else void openRelease();
      }}
      title={isZh ? `发现新版本 ${ver}，点击直接下载更新` : `New version ${ver} available`}
      style={{ height: 24, padding: '0 10px', fontSize: 12 }}
    >
      {isZh ? `有新版本 ${ver} · 更新` : `Update ${ver}`}
    </Button>
  );
}
