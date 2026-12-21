import type { UserSettingsConfig } from '@shared/types';
import {
  parseStoredUiPreferenceValue,
  readBootstrappedUiPreferencesFromDocument,
  resolveUiPreferenceValue,
  serializeUiPreferenceValue,
  UI_PREFERENCE_KEYS,
  UI_PREFERENCES_SYNCED_STORAGE_KEY,
  type PersistedUiPreferences,
  type UiPreferenceKey,
  type UiPreferenceSource,
} from '@shared/ui-preferences';
import { api } from '../api/client';
import { matchLanguage, systemLocale, type LanguagePreference, type Locale } from '../i18n/locale';
import type { CanvasInputMode, CanvasScrollbarMode } from '../utils/canvasInput';
import type { ThemeMode } from 'open-design-ui/dark-mode';
import type { Preferences } from './preferences';

export interface UiPrefStorageKeys {
  theme: string;
  locale: string;
  canvasInputMode: string;
  canvasScrollbarMode: string;
  canvasMinimapVisible: string;
  drawerPinned: string;
}

export interface InitialUiPrefs {
  theme: ThemeMode;
  languagePreference: LanguagePreference;
  canvasInputMode: CanvasInputMode;
  canvasScrollbarMode: CanvasScrollbarMode;
  canvasMinimapVisible: boolean;
  drawerPinned: boolean;
}

export interface UiPrefReconcilePatch {
  theme?: ThemeMode;
  locale?: Locale;
  languagePreference?: LanguagePreference;
  canvasInputMode?: CanvasInputMode;
  canvasScrollbarMode?: CanvasScrollbarMode;
  minimapVisible?: boolean;
  drawerPinned?: boolean;
}

export interface UiPreferencesSync {
  readonly initial: InitialUiPrefs;
  recordWrite<K extends UiPreferenceKey>(
    key: K,
    storageKey: string,
    value: NonNullable<PersistedUiPreferences[K]>,
    persist?: boolean,
  ): void;
  reconcileSettings(
    loadedSettings: UserSettingsConfig,
    callbacks: {
      applyPatch: (patch: UiPrefReconcilePatch) => void;
      applyTheme: (theme: ThemeMode) => void;
      applyLocale: (locale: Locale) => void;
    },
  ): void;
}

function readSyncedMap(preferences: Preferences): Record<string, string> {
  try {
    const raw = preferences.get(UI_PREFERENCES_SYNCED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string') out[k] = v;
    }
    return out;
  } catch {
    // fail-open: damaged sync metadata degrades cleanly to fresh reconciliation
    return {};
  }
}

function writeSyncedMap(preferences: Preferences, patch: Record<string, string>): void {
  try {
    const current = readSyncedMap(preferences);
    let changed = false;
    for (const [k, v] of Object.entries(patch)) {
      if (current[k] !== v) {
        current[k] = v;
        changed = true;
      }
    }
    if (changed) {
      preferences.set(UI_PREFERENCES_SYNCED_STORAGE_KEY, JSON.stringify(current));
    }
  } catch {
    // fail-open: storage quota or read-only errors must not block preference updates
  }
}

function readQueryLanguageOverride(): LanguagePreference | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const param = new URLSearchParams(window.location.search).get('lang');
    if (param === 'system') return 'system';
    return matchLanguage(param);
  } catch {
    // fail-open: ignore malformed query strings
    return undefined;
  }
}

export function createUiPreferencesSync(options: {
  preferences: Preferences;
  storageKeys: UiPrefStorageKeys;
  signal: AbortSignal;
  onPersistedUiPrefs: (persisted: PersistedUiPreferences) => void;
}): UiPreferencesSync {
  const { preferences, storageKeys, signal, onPersistedUiPrefs } = options;
  const uiPrefVersions: Record<UiPreferenceKey, number> = {
    theme: 0,
    locale: 0,
    canvasInputMode: 0,
    canvasScrollbarMode: 0,
    canvasMinimapVisible: 0,
    drawerPinned: 0,
  };

  const bootstrappedUi = readBootstrappedUiPreferencesFromDocument();
  const initialSynced = readSyncedMap(preferences);
  const initialSyncedUpdates: Record<string, string> = {};
  const initialLegacyBackfill: PersistedUiPreferences = {};
  const initialExplicitSync: PersistedUiPreferences = {};

  function resolveInitial<K extends UiPreferenceKey>(
    key: K,
    fallback: NonNullable<PersistedUiPreferences[K]>,
  ): NonNullable<PersistedUiPreferences[K]> {
    if (key === 'locale') {
      const queryLang = readQueryLanguageOverride();
      if (queryLang) {
        uiPrefVersions.locale += 1;
        return queryLang as NonNullable<PersistedUiPreferences[K]>;
      }
    }
    const storageKey = storageKeys[key];
    let localRaw: string | null = null;
    try {
      localRaw = preferences.get(storageKey);
    } catch {
      // fail-open: inaccessible storage falls back to server/default preferences
      localRaw = null;
    }
    const parsedLocal = parseStoredUiPreferenceValue(key, localRaw);
    const localSerialized = parsedLocal !== undefined ? serializeUiPreferenceValue(key, parsedLocal) : null;
    const serverVal = bootstrappedUi.values[key];
    const serverSerialized = serverVal !== undefined ? serializeUiPreferenceValue(key, serverVal) : undefined;
    const resolved = resolveUiPreferenceValue({
      serverValue: serverSerialized ?? undefined,
      serverSource: bootstrappedUi.sources[key],
      localValue: localSerialized,
      syncedValue: initialSynced[key],
    });
    if (resolved.origin === 'server' && resolved.value !== undefined) {
      try {
        preferences.set(storageKey, resolved.value);
      } catch {
        // fail-open: keep server preference in memory if storage write fails
      }
      initialSyncedUpdates[key] = resolved.value;
      return (parseStoredUiPreferenceValue(key, resolved.value) ?? fallback) as NonNullable<PersistedUiPreferences[K]>;
    }
    if (resolved.origin === 'local' && parsedLocal !== undefined) {
      if (serverVal === undefined) {
        (initialLegacyBackfill as Record<string, unknown>)[key] = parsedLocal;
      } else if (localSerialized !== serverSerialized) {
        (initialExplicitSync as Record<string, unknown>)[key] = parsedLocal;
      }
      return parsedLocal as NonNullable<PersistedUiPreferences[K]>;
    }
    return fallback;
  }

  const initial: InitialUiPrefs = {
    theme: resolveInitial('theme', 'dark'),
    languagePreference: resolveInitial('locale', 'zh-CN'),
    canvasInputMode: resolveInitial('canvasInputMode', 'auto'),
    canvasScrollbarMode: resolveInitial('canvasScrollbarMode', 'auto'),
    canvasMinimapVisible: resolveInitial('canvasMinimapVisible', false),
    drawerPinned: resolveInitial('drawerPinned', false),
  };

  if (Object.keys(initialSyncedUpdates).length > 0) {
    writeSyncedMap(preferences, initialSyncedUpdates);
  }

  let queuedPatch: Partial<UserSettingsConfig> = {};
  let flushPromise: Promise<void> | null = null;

  function schedulePersist(
    patch: Partial<UserSettingsConfig>,
    source: UiPreferenceSource,
  ): void {
    if (signal.aborted) return;
    if (source === 'migrated') {
      void api
        .updateSettings(patch, { keepalive: true, uiPreferenceSource: 'migrated' })
        .then((saved) => {
          if (signal.aborted) return;
          const synced: Record<string, string> = {};
          const confirmedUi: PersistedUiPreferences = {};
          for (const key of UI_PREFERENCE_KEYS) {
            if (patch[key] === undefined || uiPrefVersions[key] !== 0) continue;
            const value = saved[key];
            const serialized = serializeUiPreferenceValue(key, value);
            if (serialized !== null) {
              synced[key] = serialized;
              (confirmedUi as Record<string, unknown>)[key] = value;
            }
          }
          if (Object.keys(synced).length > 0) writeSyncedMap(preferences, synced);
          if (Object.keys(confirmedUi).length > 0) onPersistedUiPrefs(confirmedUi);
        })
        .catch(() => {
          // fail-open: local preference stays active if migration backfill fails
        });
      return;
    }

    queuedPatch = { ...queuedPatch, ...patch };
    if (flushPromise) return;
    flushPromise = (async () => {
      try {
        while (!signal.aborted && Object.keys(queuedPatch).length > 0) {
          const batch = queuedPatch;
          queuedPatch = {};
          const batchVersions: Partial<Record<UiPreferenceKey, number>> = {};
          for (const key of UI_PREFERENCE_KEYS) {
            if (batch[key] !== undefined) batchVersions[key] = uiPrefVersions[key];
          }
          try {
            const saved = await api.updateSettings(batch, { keepalive: true, uiPreferenceSource: 'explicit' });
            if (signal.aborted) return;
            const synced: Record<string, string> = {};
            const confirmedUi: PersistedUiPreferences = {};
            for (const key of UI_PREFERENCE_KEYS) {
              if (batch[key] === undefined || uiPrefVersions[key] !== batchVersions[key]) continue;
              const value = saved[key] ?? batch[key];
              const serialized = serializeUiPreferenceValue(key, value);
              if (serialized !== null) {
                synced[key] = serialized;
                (confirmedUi as Record<string, unknown>)[key] = value;
              }
            }
            if (Object.keys(synced).length > 0) writeSyncedMap(preferences, synced);
            if (Object.keys(confirmedUi).length > 0) onPersistedUiPrefs(confirmedUi);
          } catch {
            // fail-open: keep local preference active without marking it synced if backend is unreachable
          }
        }
      } finally {
        flushPromise = null;
      }
    })();
  }

  return {
    initial,
    recordWrite(key, storageKey, value, persist = true) {
      uiPrefVersions[key] += 1;
      if (!persist) return;
      const serialized = serializeUiPreferenceValue(key, value);
      if (serialized !== null) {
        try {
          preferences.set(storageKey, serialized);
        } catch {
          // fail-open: storage write failure does not prevent API persistence
        }
      }
      schedulePersist({ [key]: value } as Partial<UserSettingsConfig>, 'explicit');
    },
    reconcileSettings(loadedSettings, callbacks) {
      const syncedNow = readSyncedMap(preferences);
      const syncedPatch: Record<string, string> = {};
      const backfillPatch: Partial<UserSettingsConfig> = {};
      const explicitSyncPatch: Partial<UserSettingsConfig> = {};
      const statePatch: UiPrefReconcilePatch = {};

      for (const key of UI_PREFERENCE_KEYS) {
        if (uiPrefVersions[key] > 0) continue;
        const serverVal = loadedSettings[key];
        const storageKey = storageKeys[key];
        if (initialExplicitSync[key] !== undefined) {
          const localSerialized = serializeUiPreferenceValue(key, initialExplicitSync[key]);
          const serverSerialized = serverVal !== undefined ? serializeUiPreferenceValue(key, serverVal) : null;
          if (serverVal !== undefined && localSerialized !== null && localSerialized === serverSerialized) {
            syncedPatch[key] = serverSerialized;
          } else {
            (explicitSyncPatch as Record<string, unknown>)[key] = initialExplicitSync[key];
          }
          continue;
        }
        if (serverVal !== undefined) {
          if (bootstrappedUi.values[key] !== undefined) continue;
          let localRaw: string | null = null;
          try {
            localRaw = preferences.get(storageKey);
          } catch {
            // fail-open: unreadable storage falls back to server preference
            localRaw = null;
          }
          const parsedLocal = parseStoredUiPreferenceValue(key, localRaw);
          const localSerialized = parsedLocal !== undefined
            ? serializeUiPreferenceValue(key, parsedLocal)
            : null;
          const serverSerialized = serializeUiPreferenceValue(key, serverVal);
          if (serverSerialized === null) continue;
          if (localSerialized === serverSerialized) {
            syncedPatch[key] = serverSerialized;
            continue;
          }
          if (
            localSerialized === null ||
            (syncedNow[key] !== undefined && localSerialized === syncedNow[key])
          ) {
            try {
              preferences.set(storageKey, serverSerialized);
            } catch {
              // fail-open: apply server preference in memory even if storage write fails
            }
            syncedPatch[key] = serverSerialized;
            if (key === 'theme') {
              const mode = serverVal as ThemeMode;
              statePatch.theme = mode;
              callbacks.applyTheme(mode);
            } else if (key === 'locale') {
              const pref = serverVal as LanguagePreference;
              const resolvedLocale = pref === 'system' ? systemLocale() : pref;
              statePatch.languagePreference = pref;
              statePatch.locale = resolvedLocale;
              callbacks.applyLocale(resolvedLocale);
            } else if (key === 'canvasInputMode') {
              statePatch.canvasInputMode = serverVal as CanvasInputMode;
            } else if (key === 'canvasScrollbarMode') {
              statePatch.canvasScrollbarMode = serverVal as CanvasScrollbarMode;
            } else if (key === 'canvasMinimapVisible') {
              statePatch.minimapVisible = Boolean(serverVal);
            } else if (key === 'drawerPinned') {
              statePatch.drawerPinned = Boolean(serverVal);
            }
          }
          if (
            bootstrappedUi.values[key] === undefined &&
            localSerialized !== null &&
            localSerialized !== serverSerialized &&
            syncedNow[key] !== undefined &&
            localSerialized !== syncedNow[key] &&
            parsedLocal !== undefined
          ) {
            (explicitSyncPatch as Record<string, unknown>)[key] = parsedLocal;
          }
        } else if (initialLegacyBackfill[key] !== undefined) {
          (backfillPatch as Record<string, unknown>)[key] = initialLegacyBackfill[key];
        }
      }

      if (Object.keys(statePatch).length > 0) {
        callbacks.applyPatch(statePatch);
      }
      if (Object.keys(syncedPatch).length > 0) {
        writeSyncedMap(preferences, syncedPatch);
      }
      if (Object.keys(backfillPatch).length > 0) {
        schedulePersist(backfillPatch, 'migrated');
      }
      if (Object.keys(explicitSyncPatch).length > 0) {
        schedulePersist(explicitSyncPatch, 'explicit');
      }
    },
  };
}
