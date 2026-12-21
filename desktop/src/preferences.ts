import { readFileSync } from 'node:fs';
import type { ApiEnvironment } from '../../shared/api-environment.ts';
import { resolveOpenTvConfigPath } from '../../server/config-path.ts';
import { extractConfigUiPreferences, type PersistedUiPreferences, type UiThemeMode } from '../../shared/ui-preferences.ts';

export function resolveDesktopConfigPath(options: {
  candidateHome?: string;
  apiEnv?: ApiEnvironment;
  env?: NodeJS.ProcessEnv;
  homedir?: string;
  appRoot?: string;
} = {}): string {
  return resolveOpenTvConfigPath({ ...options, cwd: options.appRoot });
}

export function readPersistedDesktopPreferences(options: {
  configPath?: string;
  candidateHome?: string;
  apiEnv?: ApiEnvironment;
  env?: NodeJS.ProcessEnv;
  homedir?: string;
  appRoot?: string;
} = {}): PersistedUiPreferences {
  const target = options.configPath || resolveDesktopConfigPath(options);
  try {
    const raw = readFileSync(target, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    return extractConfigUiPreferences(parsed);
  } catch {
    // Missing or corrupt config falls back to the renderer defaults.
    return {};
  }
}

export function resolveDesktopStartupTheme(
  savedTheme: UiThemeMode | undefined,
  systemShouldUseDarkColors: boolean,
): { resolved: 'light' | 'dark'; themeSource: UiThemeMode } {
  if (savedTheme === 'light') {
    return { resolved: 'light', themeSource: 'light' };
  }
  if (savedTheme === 'dark') {
    return { resolved: 'dark', themeSource: 'dark' };
  }
  if (savedTheme === 'system') {
    return {
      resolved: systemShouldUseDarkColors ? 'dark' : 'light',
      themeSource: 'system',
    };
  }
  // When no theme is persisted yet, match the app's default dark canvas background
  // while leaving nativeTheme.themeSource as 'system' so prefers-color-scheme stays accurate.
  return { resolved: 'dark', themeSource: 'system' };
}
