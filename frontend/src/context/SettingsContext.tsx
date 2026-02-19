import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  ReactNode,
} from 'react';
import {
  AppearanceSettingsUpdatePayload,
  ProviderCatalogEntry,
  ProviderModelInfo,
  SettingsSnapshot,
  SettingsUpdatePayload,
  ThemePreference,
} from '@/types';
import {
  HttpError,
  fetchModelCatalog,
  fetchSettingsSnapshot,
  refreshModelCatalog as refreshModelCatalogApi,
  updateSettingsSnapshot,
} from '@/utils/apiClient';

const THEME_STORAGE_KEY = 'cocounsel-theme';
const SETTINGS_CACHE_KEY = 'cocounsel-settings-cache-v1';

const FALLBACK_PROVIDER_IDS = [
  'openrouter',
  'openai',
  'gemini',
  'huggingface',
  'ollama',
  'lmstudio',
  'localai',
  'llama.cpp',
  'gguf-local',
];

type ResolvedModel = {
  providerId: string;
  model: ProviderModelInfo;
};

type ResolvedModels = {
  chat?: ResolvedModel;
  embeddings?: ResolvedModel;
  vision?: ResolvedModel;
};

type SettingsContextValue = {
  loading: boolean;
  saving: boolean;
  error?: string;
  settings: SettingsSnapshot | null;
  catalog: ProviderCatalogEntry[];
  resolvedModels: ResolvedModels;
  themePreference: ThemePreference;
  refresh: () => Promise<void>;
  refreshModelCatalog: (providerId: string) => Promise<void>;
  updateSettings: (payload: SettingsUpdatePayload) => Promise<void>;
  setThemePreference: (theme: ThemePreference) => Promise<void>;
};

const SettingsContext = createContext<SettingsContextValue | undefined>(undefined);

function getInitialTheme(): ThemePreference {
  if (typeof window === 'undefined') {
    return 'system';
  }
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY) as ThemePreference | null;
  return stored ?? 'system';
}

function applyTheme(preference: ThemePreference): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  let effective = preference;
  if (preference === 'system') {
    if (typeof window !== 'undefined') {
      effective = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } else {
      effective = 'light';
    }
  }
  root.setAttribute('data-theme', effective);
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  }
}

function formatError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  try {
    return JSON.stringify(error);
  } catch {
    return 'Unknown error.';
  }
}

function loadCachedSettings(): SettingsSnapshot | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(SETTINGS_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SettingsSnapshot;
  } catch {
    return null;
  }
}

function persistCachedSettings(snapshot: SettingsSnapshot): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // Non-fatal cache write failure.
  }
}

function toDisplayName(providerId: string): string {
  if (providerId === 'llama.cpp') return 'llama.cpp';
  if (providerId === 'gguf-local') return 'Local GGUF Runner';
  return providerId
    .split(/[-_]/g)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function buildFallbackCatalog(): ProviderCatalogEntry[] {
  return FALLBACK_PROVIDER_IDS.map((id) => ({
    id,
    display_name: toDisplayName(id),
    capabilities: ['chat', 'embeddings', 'vision'],
    models: [],
  }));
}

function createFallbackSnapshot(theme: ThemePreference): SettingsSnapshot {
  const available = buildFallbackCatalog();
  return {
    providers: {
      primary: 'openrouter',
      secondary: 'ollama',
      defaults: {},
      api_base_urls: {},
      local_runtime_paths: {},
      modules: [
        'ingestion',
        'forensics',
        'graph',
        'timeline',
        'research',
        'strategy',
        'drafting',
        'presentation',
        'voice',
        'qa',
        'centcom',
      ],
      module_overrides: {},
      available,
    },
    credentials: { providers: [], services: {} },
    appearance: { theme },
    updated_at: null,
  };
}

function mergeMap(base: Record<string, string>, patch?: Record<string, string | null>): Record<string, string> {
  if (!patch) return base;
  const next = { ...base };
  Object.entries(patch).forEach(([key, value]) => {
    if (value === null) {
      delete next[key];
    } else {
      next[key] = value;
    }
  });
  return next;
}

function applyUpdateLocally(current: SettingsSnapshot, payload: SettingsUpdatePayload): SettingsSnapshot {
  const providers = payload.providers;
  const credentials = payload.credentials;
  const appearance = payload.appearance;
  return {
    ...current,
    providers: {
      ...current.providers,
      primary: providers?.primary ?? current.providers.primary,
      secondary: providers?.secondary ?? current.providers.secondary,
      defaults: mergeMap(current.providers.defaults ?? {}, providers?.defaults),
      api_base_urls: mergeMap(current.providers.api_base_urls ?? {}, providers?.api_base_urls),
      local_runtime_paths: mergeMap(current.providers.local_runtime_paths ?? {}, providers?.local_runtime_paths),
      module_overrides: providers?.module_overrides ?? current.providers.module_overrides,
    },
    appearance: {
      ...current.appearance,
      theme: appearance?.theme ?? current.appearance.theme,
    },
    credentials: {
      ...current.credentials,
      ...(
        credentials
          ? {
              services: {
                ...current.credentials.services,
                ...Object.fromEntries(
                  Object.entries(credentials)
                    .filter(([key]) => key !== 'provider_api_keys')
                    .map(([key, value]) => [key.replace(/_api_key$|_token$/g, ''), Boolean(value)])
                ),
              },
            }
          : {}
      ),
    },
    updated_at: new Date().toISOString(),
  };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<T>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }) as Promise<T>;
}

export function SettingsProvider({ children }: { children: ReactNode }): JSX.Element {
  const [settings, setSettings] = useState<SettingsSnapshot | null>(() => loadCachedSettings());
  const [loading, setLoading] = useState(settings === null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [catalog, setCatalog] = useState<ProviderCatalogEntry[]>(() => settings?.providers.available ?? []);
  const [themePreference, setThemePreferenceState] = useState<ThemePreference>(getInitialTheme);

  useEffect(() => {
    applyTheme(themePreference);
  }, [themePreference]);

  useEffect(() => {
    if (!settings) return;
    const serverTheme = settings.appearance.theme;
    if (serverTheme && serverTheme !== themePreference) {
      setThemePreferenceState(serverTheme);
    }
  }, [settings, themePreference]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => {
      if (themePreference === 'system') {
        applyTheme('system');
      }
    };
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [themePreference]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const snapshot = await fetchSettingsSnapshot();
      setSettings(snapshot);
      setCatalog(snapshot.providers.available ?? []);
      persistCachedSettings(snapshot);
      setError(undefined);

      // Don't block settings interactivity on external provider catalog fetches.
      void withTimeout(fetchModelCatalog(), 7000, 'Model catalog refresh timed out')
        .then((catalogEntries) => {
          if (catalogEntries.length > 0) {
            setCatalog(catalogEntries);
          }
        })
        .catch(() => {
          // Keep local snapshot catalog fallback silently.
        });
    } catch (err) {
      setError(formatError(err));
      // Keep prior/cached settings so controls remain usable if backend auth/network blips.
      if (!settings) {
        const fallback = createFallbackSnapshot(themePreference);
        setSettings(fallback);
        setCatalog(fallback.providers.available ?? []);
        persistCachedSettings(fallback);
      }
    } finally {
      setLoading(false);
    }
  }, [settings, themePreference]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const updateSettings = useCallback(
    async (payload: SettingsUpdatePayload) => {
      setSaving(true);
      try {
        const snapshot = await updateSettingsSnapshot(payload);
        setSettings(snapshot);
        persistCachedSettings(snapshot);
        setCatalog((entries) => {
          if (entries.length === 0) {
            return snapshot.providers.available ?? [];
          }
          return entries;
        });
        setError(undefined);
      } catch (err) {
        if (err instanceof HttpError && err.status === 422) {
          setError(formatError(err));
          throw err;
        }
        if (settings) {
          const optimistic = applyUpdateLocally(settings, payload);
          setSettings(optimistic);
          persistCachedSettings(optimistic);
          setError('Settings saved locally. Backend access is restricted right now; retry when API auth is available.');
          return;
        }
        setError(formatError(err));
        throw err;
      } finally {
        setSaving(false);
      }
    },
    [settings]
  );

  const refreshModelCatalog = useCallback(async (providerId: string) => {
    try {
      const refreshed = await withTimeout(
        refreshModelCatalogApi(providerId),
        12000,
        `Refreshing ${providerId} model catalog timed out`
      );
      setCatalog(refreshed);
      setError(undefined);
    } catch (err) {
      setError(formatError(err));
      throw err;
    }
  }, []);

  const setThemePreference = useCallback(
    async (theme: ThemePreference) => {
      const previous = themePreference;
      setThemePreferenceState(theme);
      const payload: SettingsUpdatePayload = { appearance: { theme } as AppearanceSettingsUpdatePayload };
      try {
        await updateSettings(payload);
      } catch (err) {
        setThemePreferenceState(previous);
        setError(formatError(err));
      }
    },
    [themePreference, updateSettings]
  );

  const catalogSource = catalog.length > 0 ? catalog : settings?.providers.available ?? [];

  const resolvedModels: ResolvedModels = useMemo(() => {
    const resolve = (modelId?: string): ResolvedModel | undefined => {
      if (!modelId) return undefined;
      for (const entry of catalogSource) {
        const model = entry.models.find((item) => item.id === modelId);
        if (model) {
          return { providerId: entry.id, model };
        }
      }
      return undefined;
    };
    const defaults = settings?.providers.defaults ?? {};
    return {
      chat: resolve(defaults.chat),
      embeddings: resolve(defaults.embeddings),
      vision: resolve(defaults.vision),
    };
  }, [catalogSource, settings?.providers.defaults]);

  const value: SettingsContextValue = {
    loading,
    saving,
    error,
    settings,
    catalog: catalogSource,
    resolvedModels,
    themePreference,
    refresh,
    refreshModelCatalog,
    updateSettings,
    setThemePreference,
  };

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettingsContext(): SettingsContextValue {
  const context = useContext(SettingsContext);
  if (!context) {
    throw new Error('useSettingsContext must be used within SettingsProvider');
  }
  return context;
}
