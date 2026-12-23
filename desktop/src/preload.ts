import type { StorageAction } from '../../shared/storage.ts';
import type { DesktopUpdateState } from '../../shared/desktop-updates.ts';
import type { UiLocale } from '../../shared/ui-preferences.ts';
import { contextBridge, ipcRenderer } from 'electron';

declare const __OPENTV_TEST_BUILD__: boolean;

export type DesktopPlatform = 'darwin' | 'win32' | 'linux';

export type DesktopMenuAction =
  | 'new-project'
  | 'link-folder'
  | 'open-settings'
  | 'reload-app';

export interface DesktopAppInfo {
  isDesktop: true;
  platform: DesktopPlatform;
  arch: string;
  appVersion: string;
  electronVersion: string;
  chromeVersion: string;
  nodeVersion: string;
  isPackaged: boolean;
  projectsDir: string;
}

export interface OpenTVDesktopBridge {
  readonly isDesktop: true;
  readonly platform: DesktopPlatform;
  readonly insetLeft: number;
  storage: StorageAction;
  selectFolder: () => Promise<string | null>;
  getAppInfo: () => Promise<DesktopAppInfo>;
  checkForUpdates: () => Promise<void>;
  getUpdateState: () => Promise<DesktopUpdateState>;
  downloadUpdate: () => Promise<DesktopUpdateState>;
  installUpdate: () => Promise<DesktopUpdateState>;
  openReleasePage: () => Promise<void>;
  exportDiagnostics: (client?: unknown) => Promise<void>;
  openLogsDir: () => Promise<void>;
  rendererError: (reason: unknown, fault: unknown) => Promise<void>;
  subscribeUpdateChecking: (callback: (checking: boolean) => void) => () => void;
  subscribeUpdateState: (callback: (state: DesktopUpdateState) => void) => () => void;
  switchApiEnvironment?: (environment: 'prod' | 'test') => Promise<void>;
  setLocale: (locale: UiLocale) => Promise<void>;
  setTheme: (theme: 'light' | 'dark', themeSource?: 'light' | 'dark' | 'system') => Promise<void>;
  openExternal: (url: string) => Promise<{ ok: boolean; error?: string }>;
  windowMinimize: () => Promise<void>;
  windowToggleMaximize: () => Promise<void>;
  windowClose: () => Promise<void>;
  subscribeMenuActions: (callback: (action: DesktopMenuAction) => void) => () => void;
}

const rawPlatform = typeof process !== 'undefined' ? process.platform : 'linux';
const platform: DesktopPlatform =
  rawPlatform === 'darwin' || rawPlatform === 'win32' ? rawPlatform : 'linux';

ipcRenderer.on('opentv:service-offline', () => {
  window.dispatchEvent(new Event('opentv:service-offline'));
});
ipcRenderer.on('opentv:service-recovered', () => {
  window.dispatchEvent(new Event('opentv:service-recovered'));
});

// Replay the current state if Settings opens after a menu check has started.
let checking = false;
const updateListeners = new Set<(checking: boolean) => void>();
ipcRenderer.on('opentv:update-checking', (_event, value: boolean) => {
  checking = value;
  for (const listener of updateListeners) listener(checking);
});

let latestUpdateState: DesktopUpdateState | undefined;
const updateStateListeners = new Set<(state: DesktopUpdateState) => void>();
ipcRenderer.on('sig-dream:update-state', (_event, value: DesktopUpdateState) => {
  latestUpdateState = value;
  for (const listener of updateStateListeners) listener(value);
});

const bridge: OpenTVDesktopBridge = {
  isDesktop: true,
  ...(__OPENTV_TEST_BUILD__ ? {
    switchApiEnvironment: (environment: 'prod' | 'test') => ipcRenderer.invoke('opentv:switch-api-environment', environment),
  } : {}),
  platform,
  insetLeft: platform === 'darwin' ? 76 : 0,
  storage: (command, group) => ipcRenderer.invoke('opentv:storage', command, group),
  selectFolder: () => ipcRenderer.invoke('opentv:select-folder'),
  getAppInfo: () => ipcRenderer.invoke('opentv:get-app-info'),
  exportDiagnostics: client => ipcRenderer.invoke('opentv:export-diagnostics', client),
  openLogsDir: () => ipcRenderer.invoke('opentv:open-logs-dir'),
  rendererError: (reason, fault) => ipcRenderer.invoke('opentv:renderer-error', reason, fault),
  checkForUpdates: () => ipcRenderer.invoke('opentv:check-for-updates'),
  getUpdateState: () => ipcRenderer.invoke('sig-dream:update-get-state'),
  downloadUpdate: () => ipcRenderer.invoke('sig-dream:update-download'),
  installUpdate: () => ipcRenderer.invoke('sig-dream:update-install'),
  openReleasePage: () => ipcRenderer.invoke('sig-dream:update-open-release'),
  subscribeUpdateChecking(callback) {
    updateListeners.add(callback);
    callback(checking);
    return () => { updateListeners.delete(callback); };
  },
  subscribeUpdateState(callback) {
    updateStateListeners.add(callback);
    if (latestUpdateState) callback(latestUpdateState);
    return () => { updateStateListeners.delete(callback); };
  },
  setLocale: locale => ipcRenderer.invoke('opentv:set-locale', locale),
  setTheme: (theme, themeSource) => ipcRenderer.invoke('opentv:set-theme', theme, themeSource),
  openExternal: url => ipcRenderer.invoke('opentv:open-external', url),
  windowMinimize: () => ipcRenderer.invoke('opentv:window-minimize'),
  windowToggleMaximize: () => ipcRenderer.invoke('opentv:window-toggle-maximize'),
  windowClose: () => ipcRenderer.invoke('opentv:window-close'),
  subscribeMenuActions: callback => {
    const handler = (_event: unknown, action: DesktopMenuAction) => {
      callback(action);
    };
    ipcRenderer.on('opentv:menu-action', handler);
    return () => {
      ipcRenderer.removeListener('opentv:menu-action', handler);
    };
  },
};

contextBridge.exposeInMainWorld('__OPENTV_DESKTOP__', bridge);
contextBridge.exposeInMainWorld('opentvDesktop', { selectFolder: bridge.selectFolder });
