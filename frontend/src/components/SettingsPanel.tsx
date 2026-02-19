import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useSettingsContext } from '@/context/SettingsContext';
import { ProviderCatalogEntry, ProviderHealth, ThemePreference } from '@/types';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { Check, Info, AlertTriangle, RefreshCw } from 'lucide-react';

type TabId = 'providers' | 'credentials' | 'research' | 'appearance';

const TABS: { id: TabId; label: string }[] = [
  { id: 'providers', label: 'Providers' },
  { id: 'credentials', label: 'Credentials' },
  { id: 'research', label: 'Research Tools' },
  { id: 'appearance', label: 'Appearance' },
];

function capabilityModels(
  provider: ProviderCatalogEntry | undefined,
  capability: 'chat' | 'embeddings' | 'vision'
) {
  if (!provider) return [];
  return provider.models.filter((model) => model.capabilities.includes(capability));
}

type CapabilityKey = 'chat' | 'embeddings' | 'vision';
type ModuleOverride = { provider_id: string; model_id: string };
type ModuleOverrideState = Record<string, Partial<Record<CapabilityKey, ModuleOverride>>>;

export function SettingsPanel(): JSX.Element {
  const {
    settings,
    catalog,
    refresh,
    updateSettings,
    refreshModelCatalog,
    themePreference,
    setThemePreference,
    loading,
    saving,
    error,
  } = useSettingsContext();

  const [activeTab, setActiveTab] = useState<TabId>('providers');
  const [primaryProvider, setPrimaryProvider] = useState('');
  const [secondaryProvider, setSecondaryProvider] = useState('');
  const [chatModel, setChatModel] = useState('');
  const [embeddingModel, setEmbeddingModel] = useState('');
  const [visionModel, setVisionModel] = useState('');
  const [ingestionLlmModel, setIngestionLlmModel] = useState('');
  const [ingestionEmbeddingModel, setIngestionEmbeddingModel] = useState('');
  const [providerKeys, setProviderKeys] = useState<Record<string, string>>({});
  const [keysToClear, setKeysToClear] = useState<Record<string, boolean>>({});
  const [apiBaseUrls, setApiBaseUrls] = useState<Record<string, string>>({});
  const [localRuntimePaths, setLocalRuntimePaths] = useState<Record<string, string>>({});
  const [moduleOverrides, setModuleOverrides] = useState<ModuleOverrideState>({});
  const [showAdvancedOverrides, setShowAdvancedOverrides] = useState(false);

  // Health Check State
  const [healthStatus, setHealthStatus] = useState<Record<string, ProviderHealth>>({});

  useEffect(() => {
    let mounted = true;
    const pollHealth = async () => {
      try {
        const { fetchProviderHealth } = await import('@/utils/apiClient');
        const data = await fetchProviderHealth();
        if (mounted) {
          setHealthStatus(data.providers);
        }
      } catch (err) {
        console.error('Provider health check failed:', err);
      }
    };

    pollHealth(); // Initial check
    const interval = setInterval(pollHealth, 30000); // Poll every 30s
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, []);
  const [refreshingProvider, setRefreshingProvider] = useState<string | null>(null);
  const [courtListenerToken, setCourtListenerToken] = useState('');
  const [clearCourtListener, setClearCourtListener] = useState(false);
  const [pacerToken, setPacerToken] = useState('');
  const [clearPacerToken, setClearPacerToken] = useState(false);
  const [unicourtToken, setUnicourtToken] = useState('');
  const [clearUnicourtToken, setClearUnicourtToken] = useState(false);
  const [lacsToken, setLacsToken] = useState('');
  const [clearLacsToken, setClearLacsToken] = useState(false);
  const [caselawToken, setCaselawToken] = useState('');
  const [clearCaselawToken, setClearCaselawToken] = useState(false);
  const [researchToken, setResearchToken] = useState('');
  const [clearResearchToken, setClearResearchToken] = useState(false);
  const [youcomToken, setYoucomToken] = useState('');
  const [clearYoucomToken, setClearYoucomToken] = useState(false);

  const providerCatalog = catalog.length > 0 ? catalog : settings?.providers.available ?? [];

  useEffect(() => {
    if (!settings) return;
    const fallbackPrimary =
      settings.providers.primary ??
      settings.providers.available?.[0]?.id ??
      '';
    setPrimaryProvider(fallbackPrimary);
    setSecondaryProvider(settings.providers.secondary ?? '');
    const defaults = settings.providers.defaults ?? {};
    setChatModel(defaults['chat'] ?? '');
    setEmbeddingModel(defaults['embeddings'] ?? '');
    setVisionModel(defaults['vision'] ?? '');
    setIngestionLlmModel(defaults['ingestion_llm'] ?? '');
    setIngestionEmbeddingModel(defaults['ingestion_embedding'] ?? '');
    setProviderKeys({});
    setKeysToClear({});
    setApiBaseUrls(settings.providers.api_base_urls ?? {});
    setLocalRuntimePaths(settings.providers.local_runtime_paths ?? {});
    setModuleOverrides((settings.providers.module_overrides ?? {}) as ModuleOverrideState);
    setShowAdvancedOverrides(false);
    setCourtListenerToken('');
    setClearCourtListener(false);
    setPacerToken('');
    setClearPacerToken(false);
    setUnicourtToken('');
    setClearUnicourtToken(false);
    setLacsToken('');
    setClearLacsToken(false);
    setCaselawToken('');
    setClearCaselawToken(false);
    setResearchToken('');
    setClearResearchToken(false);
    setYoucomToken('');
    setClearYoucomToken(false);
  }, [settings]);

  useEffect(() => {
    if (primaryProvider || providerCatalog.length === 0) return;
    setPrimaryProvider(providerCatalog[0].id);
  }, [primaryProvider, providerCatalog]);

  const providerStatus = useMemo(() => {
    const map = new Map<string, boolean>();
    settings?.credentials.providers.forEach((entry) => {
      map.set(entry.provider_id, entry.has_api_key);
    });
    return map;
  }, [settings?.credentials.providers]);

  const serviceStatus = settings?.credentials.services ?? {};

  const selectedPrimary = providerCatalog.find((entry) => entry.id === primaryProvider);
  const availableModules = settings?.providers.modules ?? [];

  const ensureModelSelection = useCallback(
    (
      provider: ProviderCatalogEntry | undefined,
      capability: 'chat' | 'embeddings' | 'vision',
      current: string
    ) => {
      if (!provider) return current;
      const models = capabilityModels(provider, capability);
      if (models.length === 0) {
        return '';
      }
      if (current && models.some((model) => model.id === current)) {
        return current;
      }
      return models[0].id;
    },
    []
  );

  useEffect(() => {
    setChatModel((current) => ensureModelSelection(selectedPrimary, 'chat', current));
  }, [ensureModelSelection, selectedPrimary]);

  useEffect(() => {
    setEmbeddingModel((current) => ensureModelSelection(selectedPrimary, 'embeddings', current));
  }, [ensureModelSelection, selectedPrimary]);

  useEffect(() => {
    setVisionModel((current) => ensureModelSelection(selectedPrimary, 'vision', current));
  }, [ensureModelSelection, selectedPrimary]);

  useEffect(() => {
    setIngestionLlmModel((current) => ensureModelSelection(selectedPrimary, 'chat', current));
  }, [ensureModelSelection, selectedPrimary]);

  useEffect(() => {
    setIngestionEmbeddingModel((current) => ensureModelSelection(selectedPrimary, 'embeddings', current));
  }, [ensureModelSelection, selectedPrimary]);

  const handleProvidersSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!primaryProvider) {
      return;
    }
    const baseUrlOverrides: Record<string, string | null> = {};
    Object.entries(apiBaseUrls).forEach(([providerId, baseUrl]) => {
      const trimmed = baseUrl.trim();
      baseUrlOverrides[providerId] = trimmed.length > 0 ? trimmed : null;
    });
    const overridePayload: Record<string, Record<string, ModuleOverride>> = {};
    Object.entries(moduleOverrides).forEach(([moduleId, capabilities]) => {
      const cleanCapabilities: Record<string, ModuleOverride> = {};
      (['chat', 'embeddings', 'vision'] as CapabilityKey[]).forEach((capability) => {
        const mapping = capabilities[capability];
        if (mapping?.provider_id && mapping?.model_id) {
          cleanCapabilities[capability] = {
            provider_id: mapping.provider_id,
            model_id: mapping.model_id,
          };
        }
      });
      if (Object.keys(cleanCapabilities).length > 0) {
        overridePayload[moduleId] = cleanCapabilities;
      }
    });
    await updateSettings({
      providers: {
        primary: primaryProvider,
        secondary: secondaryProvider ? secondaryProvider : null,
        defaults: {
          chat: chatModel || null,
          embeddings: embeddingModel || null,
          vision: visionModel || null,
          ingestion_llm: ingestionLlmModel || null,
          ingestion_embedding: ingestionEmbeddingModel || null,
        },
        api_base_urls: baseUrlOverrides,
        local_runtime_paths: localRuntimePaths,
        module_overrides: overridePayload,
      },
    });
  };

  const updateModuleOverride = (
    moduleId: string,
    capability: CapabilityKey,
    patch: Partial<ModuleOverride>
  ) => {
    setModuleOverrides((current) => {
      const moduleKey = moduleId.toLowerCase();
      const existingModule = current[moduleKey] ?? {};
      const existing = existingModule[capability] ?? { provider_id: primaryProvider, model_id: '' };
      const next = { ...existing, ...patch };
      const provider = providerCatalog.find((entry) => entry.id === next.provider_id);
      const models = capabilityModels(provider, capability);
      if (!next.model_id || !models.some((model) => model.id === next.model_id)) {
        next.model_id = models[0]?.id ?? '';
      }
      return {
        ...current,
        [moduleKey]: {
          ...existingModule,
          [capability]: next,
        },
      };
    });
  };

  const handleRefreshModels = async (providerId: string) => {
    setRefreshingProvider(providerId);
    try {
      await refreshModelCatalog(providerId);
    } finally {
      setRefreshingProvider(null);
    }
  };

  const handleCredentialsSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const apiKeys: Record<string, string | null> = {};
    Object.entries(providerKeys).forEach(([id, value]) => {
      if (value && value.trim().length > 0) {
        apiKeys[id] = value.trim();
      }
    });
    Object.entries(keysToClear).forEach(([id, remove]) => {
      if (remove) {
        apiKeys[id] = null;
      }
    });
    if (Object.keys(apiKeys).length === 0) {
      return;
    }
    await updateSettings({
      credentials: {
        provider_api_keys: apiKeys,
      },
    });
    setProviderKeys({});
    setKeysToClear({});
  };

  const handleResearchSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const credentials: Record<string, string | null> = {};
    let hasUpdate = false;
    if (clearCourtListener || courtListenerToken.trim().length > 0) {
      credentials.courtlistener_token = clearCourtListener ? null : courtListenerToken.trim();
      hasUpdate = true;
    }
    if (clearPacerToken || pacerToken.trim().length > 0) {
      credentials.pacer_api_key = clearPacerToken ? null : pacerToken.trim();
      hasUpdate = true;
    }
    if (clearUnicourtToken || unicourtToken.trim().length > 0) {
      credentials.unicourt_api_key = clearUnicourtToken ? null : unicourtToken.trim();
      hasUpdate = true;
    }
    if (clearLacsToken || lacsToken.trim().length > 0) {
      credentials.lacs_api_key = clearLacsToken ? null : lacsToken.trim();
      hasUpdate = true;
    }
    if (clearCaselawToken || caselawToken.trim().length > 0) {
      credentials.caselaw_api_key = clearCaselawToken ? null : caselawToken.trim();
      hasUpdate = true;
    }
    if (clearResearchToken || researchToken.trim().length > 0) {
      credentials.research_browser_api_key = clearResearchToken ? null : researchToken.trim();
      hasUpdate = true;
    }
    if (clearYoucomToken || youcomToken.trim().length > 0) {
      credentials.youcom_api_key = clearYoucomToken ? null : youcomToken.trim();
      hasUpdate = true;
    }
    if (!hasUpdate) {
      return;
    }
    await updateSettings({
      credentials: credentials,
    });
    setCourtListenerToken('');
    setPacerToken('');
    setUnicourtToken('');
    setLacsToken('');
    setCaselawToken('');
    setResearchToken('');
    setYoucomToken('');
    setClearCourtListener(false);
    setClearPacerToken(false);
    setClearUnicourtToken(false);
    setClearLacsToken(false);
    setClearCaselawToken(false);
    setClearResearchToken(false);
    setClearYoucomToken(false);
  };

  const handleThemeChange = (value: ThemePreference) => {
    void setThemePreference(value);
  };

  const providerTab = (
    <form className="space-y-8" onSubmit={handleProvidersSubmit}>
      <fieldset disabled={saving} className="space-y-6">
        <legend className="sr-only">Provider selection</legend>

        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-4">
            <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 text-foreground">
              Primary Provider
              <div className="mt-2">
                <Select value={primaryProvider} onValueChange={setPrimaryProvider}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select primary provider" />
                  </SelectTrigger>
                  <SelectContent>
                    {providerCatalog.map((entry) => (
                      <SelectItem key={entry.id} value={entry.id}>
                        {entry.display_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </label>

            <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 text-foreground">
              Secondary Provider
              <div className="mt-2">
                <Select
                  value={secondaryProvider || 'none'}
                  onValueChange={(value) => setSecondaryProvider(value === 'none' ? '' : value)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="None" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {providerCatalog
                      .filter((entry) => entry.id !== primaryProvider)
                      .map((entry) => (
                        <SelectItem key={entry.id} value={entry.id}>
                          {entry.display_name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            </label>
          </div>
        </div>

        <div className="space-y-4">
          <h3 className="text-lg font-medium tracking-tight text-foreground">Model Defaults</h3>
          <div className="grid gap-6 md:grid-cols-3">
            <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 text-foreground">
              Chat Model
              <div className="mt-2">
                <Select value={chatModel} onValueChange={setChatModel}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select chat model" />
                  </SelectTrigger>
                  <SelectContent>
                    {capabilityModels(selectedPrimary, 'chat').map((model) => (
                      <SelectItem key={model.id} value={model.id}>
                        {model.display_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </label>

            <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 text-foreground">
              Embedding Model
              <div className="mt-2">
                <Select value={embeddingModel} onValueChange={setEmbeddingModel}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select embedding model" />
                  </SelectTrigger>
                  <SelectContent>
                    {capabilityModels(selectedPrimary, 'embeddings').map((model) => (
                      <SelectItem key={model.id} value={model.id}>
                        {model.display_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </label>

            <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 text-foreground">
              Vision Model
              <div className="mt-2">
                <Select value={visionModel} onValueChange={setVisionModel}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select vision model" />
                  </SelectTrigger>
                  <SelectContent>
                    {capabilityModels(selectedPrimary, 'vision').map((model) => (
                      <SelectItem key={model.id} value={model.id}>
                        {model.display_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </label>
          </div>
        </div>

        <div className="space-y-4 pt-4 border-t border-border">
          <h3 className="text-lg font-medium tracking-tight text-foreground">Ingestion Defaults</h3>
          <p className="text-sm text-muted-foreground">
            Select specific models for document ingestion and indexing tasks.
          </p>
          <div className="grid gap-6 md:grid-cols-2">
            <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 text-foreground">
              Ingestion LLM
              <div className="mt-2">
                <Select value={ingestionLlmModel} onValueChange={setIngestionLlmModel}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select ingestion LLM" />
                  </SelectTrigger>
                  <SelectContent>
                    {capabilityModels(selectedPrimary, 'chat').map((model) => (
                      <SelectItem key={model.id} value={model.id}>
                        {model.display_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </label>

            <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 text-foreground">
              Ingestion Embedding
              <div className="mt-2">
                <Select
                  value={ingestionEmbeddingModel}
                  onValueChange={setIngestionEmbeddingModel}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select ingestion embedding" />
                  </SelectTrigger>
                  <SelectContent>
                    {capabilityModels(selectedPrimary, 'embeddings').map((model) => (
                      <SelectItem key={model.id} value={model.id}>
                        {model.display_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </label>
          </div>
        </div>

        <div className="space-y-4 pt-4 border-t border-border">
          <h3 className="text-lg font-medium tracking-tight text-foreground">Provider Endpoints</h3>
          <p className="text-sm text-muted-foreground">
            Configure API base URLs for cloud and local runtimes (OpenRouter, LocalAI, LM Studio, Ollama).
          </p>
          <div className="space-y-4">
            {providerCatalog.map((entry) => {
              const health = healthStatus[entry.id];
              const isLocal = ['ollama', 'lmstudio', 'localai'].includes(entry.id);
              const isCloud = ['openrouter', 'openai', 'gemini'].includes(entry.id);

              return (
                <div key={entry.id} className="p-4 rounded-lg bg-card border border-border">
                  <div className="flex flex-col gap-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-foreground">{entry.display_name} Base URL</span>
                        {health && (
                          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-background border border-border">
                            <span
                              className={cn(
                                "h-2 w-2 rounded-full",
                                health.status === 'ok' ? "bg-green-500" : "bg-red-500"
                              )}
                            />
                            {health.latency_ms !== null && (
                              <span className="text-xs font-mono text-muted-foreground">{health.latency_ms}ms</span>
                            )}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="text-xs font-medium text-primary hover:underline flex items-center gap-1.5"
                        onClick={() => handleRefreshModels(entry.id)}
                        disabled={refreshingProvider === entry.id || saving || loading}
                      >
                        <RefreshCw className={cn("h-3 w-3", refreshingProvider === entry.id && "animate-spin")} />
                        {refreshingProvider === entry.id ? 'Refreshing...' : 'Refresh models'}
                      </button>
                    </div>

                    <input
                      type="url"
                      placeholder="https://"
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                      value={apiBaseUrls[entry.id] ?? ''}
                      onChange={(event) =>
                        setApiBaseUrls((current) => ({ ...current, [entry.id]: event.target.value }))
                      }
                    />

                    <div className="flex items-center justify-between">
                      {isCloud && health?.signup_url && (
                        <a
                          href={health.signup_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-primary hover:underline flex items-center gap-1"
                        >
                          Get API Key ↗
                        </a>
                      )}

                      {isLocal && health?.status === 'unreachable' && health.setup_hint && (
                        <div className="flex items-start gap-2 p-2 rounded bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 text-xs font-mono w-full">
                          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                          <div className="whitespace-pre-wrap">{health.setup_hint}</div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-4 pt-4 border-t border-border">
          <h3 className="text-lg font-medium tracking-tight text-foreground">Local Runtime Paths</h3>
          <p className="text-sm text-muted-foreground">Optional overrides for local runners (llama.cpp, GGUF, Ollama).</p>
          <div className="space-y-4">
            {['ollama', 'llama.cpp', 'gguf-local', 'localai', 'lmstudio'].map((providerId) => {
              const entry = providerCatalog.find((item) => item.id === providerId);
              const label = entry?.display_name ?? providerId;
              return (
                <label key={providerId} className="block text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 text-foreground">
                  {label} Path
                  <input
                    type="text"
                    value={localRuntimePaths[providerId] ?? ''}
                    placeholder="/path/to/runtime"
                    className="mt-2 flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                    onChange={(event) =>
                      setLocalRuntimePaths((current) => ({
                        ...current,
                        [providerId]: event.target.value,
                      }))
                    }
                  />
                </label>
              );
            })}
          </div>
        </div>

        <div className="space-y-4 pt-4 border-t border-border">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-medium tracking-tight text-foreground">Module Overrides</h3>
              <p className="text-sm text-muted-foreground mt-1">
                Advanced controls for per-module chat/embedding/vision routing.
              </p>
            </div>
            <button
              type="button"
              className="text-sm font-medium text-primary hover:underline"
              onClick={() => setShowAdvancedOverrides((current) => !current)}
            >
              {showAdvancedOverrides ? 'Hide Advanced Settings' : 'Show Advanced Settings'}
            </button>
          </div>

          {showAdvancedOverrides && (
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {availableModules.map((moduleId) => (
                <article key={moduleId} className="rounded-lg border border-border bg-card text-card-foreground shadow-sm p-4">
                  <h4 className="font-semibold text-sm mb-4 capitalize">{moduleId}</h4>
                  <div className="space-y-4">
                    {(['chat', 'embeddings', 'vision'] as CapabilityKey[]).map((capability) => {
                      const override = moduleOverrides[moduleId]?.[capability] ?? {
                        provider_id: primaryProvider,
                        model_id: '',
                      };
                      const providerOptions = providerCatalog;
                      const selectedProvider = providerCatalog.find((entry) => entry.id === override.provider_id);
                      const modelOptions = capabilityModels(selectedProvider, capability);

                      return (
                        <div key={`${moduleId}-${capability}`} className="space-y-2">
                          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{capability}</span>
                          <Select
                            value={override.provider_id}
                            onValueChange={(val) =>
                              updateModuleOverride(moduleId, capability, {
                                provider_id: val,
                                model_id: '',
                              })
                            }
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder="Provider" />
                            </SelectTrigger>
                            <SelectContent>
                              {providerOptions.map((entry) => (
                                <SelectItem key={entry.id} value={entry.id}>
                                  {entry.display_name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>

                          <Select
                            value={override.model_id}
                            onValueChange={(val) =>
                              updateModuleOverride(moduleId, capability, { model_id: val })
                            }
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder="Model" />
                            </SelectTrigger>
                            <SelectContent>
                              {modelOptions.length === 0 && <SelectItem value="none">No model</SelectItem>}
                              {modelOptions.map((model) => (
                                <SelectItem key={model.id} value={model.id}>
                                  {model.display_name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      );
                    })}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        <div className="sticky bottom-0 bg-background/95 backdrop-blur py-4 border-t border-border mt-8">
          <button
            type="submit"
            disabled={saving || !primaryProvider}
            className="inline-flex items-center justify-center rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 bg-primary text-primary-foreground hover:bg-primary/90 h-10 px-4 py-2 w-full md:w-auto"
          >
            {saving ? 'Saving...' : 'Save Provider Preferences'}
          </button>
        </div>
      </fieldset>
    </form>
  );

  const credentialsTab = (
    <form className="space-y-8" onSubmit={handleCredentialsSubmit}>
      <fieldset disabled={saving} className="space-y-6">
        <legend className="sr-only">Provider credentials</legend>
        <div className="grid gap-6">
          {providerCatalog.map((entry) => (
            <div key={entry.id} className="grid gap-2">
              <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 text-foreground">
                {entry.display_name} API Key
                <div className="mt-2 flex gap-2">
                  <input
                    type="password"
                    placeholder={providerStatus.get(entry.id) ? 'Stored' : 'Enter API key'}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                    value={providerKeys[entry.id] ?? ''}
                    onChange={(event) =>
                      setProviderKeys((current) => ({ ...current, [entry.id]: event.target.value }))
                    }
                  />
                  {providerStatus.get(entry.id) && (
                    <button
                      type="button"
                      className={cn(
                        "inline-flex items-center justify-center rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 h-10 px-4 py-2",
                        keysToClear[entry.id]
                          ? "bg-secondary text-secondary-foreground hover:bg-secondary/80"
                          : "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                      )}
                      onClick={() =>
                        setKeysToClear((current) => ({ ...current, [entry.id]: !current[entry.id] }))
                      }
                    >
                      {keysToClear[entry.id] ? 'Restore' : 'Remove'}
                    </button>
                  )}
                </div>
              </label>
            </div>
          ))}
        </div>

        <div className="sticky bottom-0 bg-background/95 backdrop-blur py-4 border-t border-border mt-8">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 bg-primary text-primary-foreground hover:bg-primary/90 h-10 px-4 py-2 w-full md:w-auto"
          >
            {saving ? 'Saving...' : 'Save Credentials'}
          </button>
        </div>
      </fieldset>
    </form>
  );

  const researchTab = (
    <form className="space-y-8" onSubmit={handleResearchSubmit}>
      <fieldset disabled={saving} className="space-y-6">
        <legend className="sr-only">Research integrations</legend>
        <div className="grid gap-6">
          <div className="grid gap-2">
            <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 text-foreground">
              CourtListener Token
              <div className="mt-2 flex gap-2">
                <input
                  type="password"
                  placeholder={serviceStatus.courtlistener ? 'Stored' : 'Enter token'}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  value={courtListenerToken}
                  onChange={(event) => setCourtListenerToken(event.target.value)}
                />
                {serviceStatus.courtlistener && (
                  <button
                    type="button"
                    className={cn(
                      "inline-flex items-center justify-center rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 h-10 px-4 py-2",
                      clearCourtListener ? "bg-secondary text-secondary-foreground hover:bg-secondary/80" : "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    )}
                    onClick={() => setClearCourtListener((current) => !current)}
                  >
                    {clearCourtListener ? 'Keep' : 'Remove'}
                  </button>
                )}
              </div>
            </label>
          </div>

          {/* Repeat for other research services with same styling structure */}
          <div className="grid gap-2">
            <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 text-foreground">
              PACER API Key
              <div className="mt-2 flex gap-2">
                <input
                  type="password"
                  placeholder={serviceStatus.pacer ? 'Stored' : 'Enter API key'}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  value={pacerToken}
                  onChange={(event) => setPacerToken(event.target.value)}
                />
                {serviceStatus.pacer && (
                  <button
                    type="button"
                    className={cn(
                      "inline-flex items-center justify-center rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 h-10 px-4 py-2",
                      clearPacerToken ? "bg-secondary text-secondary-foreground hover:bg-secondary/80" : "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    )}
                    onClick={() => setClearPacerToken((current) => !current)}
                  >
                    {clearPacerToken ? 'Keep' : 'Remove'}
                  </button>
                )}
              </div>
            </label>
          </div>

          {/* UniCourt */}
          <div className="grid gap-2">
            <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 text-foreground">
              UniCourt API Key
              <div className="mt-2 flex gap-2">
                <input
                  type="password"
                  placeholder={serviceStatus.unicourt ? 'Stored' : 'Enter API key'}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  value={unicourtToken}
                  onChange={(event) => setUnicourtToken(event.target.value)}
                />
                {serviceStatus.unicourt && (
                  <button
                    type="button"
                    className={cn(
                      "inline-flex items-center justify-center rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 h-10 px-4 py-2",
                      clearUnicourtToken ? "bg-secondary text-secondary-foreground hover:bg-secondary/80" : "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    )}
                    onClick={() => setClearUnicourtToken((current) => !current)}
                  >
                    {clearUnicourtToken ? 'Keep' : 'Remove'}
                  </button>
                )}
              </div>
            </label>
          </div>

          {/* Case.law */}
          <div className="grid gap-2">
            <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 text-foreground">
              Case.law API Key
              <div className="mt-2 flex gap-2">
                <input
                  type="password"
                  placeholder={serviceStatus.caselaw ? 'Stored' : 'Enter API key'}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  value={caselawToken}
                  onChange={(event) => setCaselawToken(event.target.value)}
                />
                {serviceStatus.caselaw && (
                  <button
                    type="button"
                    className={cn(
                      "inline-flex items-center justify-center rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 h-10 px-4 py-2",
                      clearCaselawToken ? "bg-secondary text-secondary-foreground hover:bg-secondary/80" : "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    )}
                    onClick={() => setClearCaselawToken((current) => !current)}
                  >
                    {clearCaselawToken ? 'Keep' : 'Remove'}
                  </button>
                )}
              </div>
            </label>
          </div>

          {/* Research Browser */}
          <div className="grid gap-2">
            <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 text-foreground">
              Research Browser API Key
              <div className="mt-2 flex gap-2">
                <input
                  type="password"
                  placeholder={serviceStatus.research_browser ? 'Stored' : 'Enter API key'}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  value={researchToken}
                  onChange={(event) => setResearchToken(event.target.value)}
                />
                {serviceStatus.research_browser && (
                  <button
                    type="button"
                    className={cn(
                      "inline-flex items-center justify-center rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 h-10 px-4 py-2",
                      clearResearchToken ? "bg-secondary text-secondary-foreground hover:bg-secondary/80" : "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    )}
                    onClick={() => setClearResearchToken((current) => !current)}
                  >
                    {clearResearchToken ? 'Keep' : 'Remove'}
                  </button>
                )}
              </div>
            </label>
          </div>

          <div className="grid gap-2">
            <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 text-foreground">
              You.com API Key (Default Web Search)
              <div className="mt-2 flex gap-2">
                <input
                  type="password"
                  placeholder={serviceStatus.youcom ? 'Stored' : 'Enter API key'}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                  value={youcomToken}
                  onChange={(event) => setYoucomToken(event.target.value)}
                />
                {serviceStatus.youcom && (
                  <button
                    type="button"
                    className={cn(
                      "inline-flex items-center justify-center rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 h-10 px-4 py-2",
                      clearYoucomToken ? "bg-secondary text-secondary-foreground hover:bg-secondary/80" : "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    )}
                    onClick={() => setClearYoucomToken((current) => !current)}
                  >
                    {clearYoucomToken ? 'Keep' : 'Remove'}
                  </button>
                )}
              </div>
            </label>
            <p className="text-xs text-muted-foreground">
              Used by the `websearch` connector endpoint `https://ydc-index.io/v1/search`.
            </p>
          </div>
        </div>

        <div className="sticky bottom-0 bg-background/95 backdrop-blur py-4 border-t border-border mt-8">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 bg-primary text-primary-foreground hover:bg-primary/90 h-10 px-4 py-2 w-full md:w-auto"
          >
            {saving ? 'Saving...' : 'Save Research Credentials'}
          </button>
        </div>
      </fieldset>
    </form>
  );

  const appearanceTab = (
    <form className="space-y-8" onSubmit={(event) => event.preventDefault()}>
      <fieldset disabled={saving} className="space-y-6">
        <legend className="sr-only">Theme preference</legend>
        <h3 className="text-lg font-medium tracking-tight text-foreground">Interface Theme</h3>
        <div className="grid grid-cols-3 gap-4">
          {(['system', 'light', 'dark'] as ThemePreference[]).map((value) => (
            <label
              key={value}
              className={cn(
                "flex flex-col items-center justify-center p-4 rounded-lg border-2 border-muted bg-popover hover:bg-accent hover:text-accent-foreground cursor-pointer transition-all",
                themePreference === value && "border-primary bg-accent text-accent-foreground"
              )}
            >
              <input
                type="radio"
                name="theme-preference"
                value={value}
                checked={themePreference === value}
                onChange={() => handleThemeChange(value)}
                className="sr-only"
              />
              <span className="capitalize font-medium">{value === 'system' ? 'Match System' : value}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </form>
  );

  const renderTab = () => {
    switch (activeTab) {
      case 'providers':
        return providerTab;
      case 'credentials':
        return credentialsTab;
      case 'research':
        return researchTab;
      case 'appearance':
        return appearanceTab;
      default:
        return null;
    }
  };

  return (
    <section className="container max-w-5xl mx-auto py-8 space-y-8 settings-page apex-settings-page">
      <header className="space-y-2">
        <h2 className="text-3xl font-bold tracking-tight text-foreground">Settings</h2>
        <p className="text-muted-foreground">Manage your AI providers, credentials, and application preferences.</p>

        {error && (
          <div className="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 flex items-center justify-between gap-3 settings-error-banner">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              <p className="text-sm font-medium">
                {error.includes('denied')
                  ? 'Settings API access is restricted. You can still edit local settings in this session.'
                  : error}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={loading}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs rounded-md border border-current/40 hover:bg-white/5 disabled:opacity-60"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              Retry
            </button>
          </div>
        )}
      </header>

      <div className="flex flex-col md:flex-row gap-8">
        <aside className="w-full md:w-64 shrink-0">
          <nav className="flex md:flex-col space-x-2 md:space-x-0 md:space-y-1 settings-nav">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={cn(
                  "inline-flex items-center whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 h-9 px-4 py-2 justify-start settings-nav-btn",
                  activeTab === tab.id
                    ? "bg-secondary text-secondary-foreground shadow-sm"
                    : "hover:bg-muted hover:text-muted-foreground bg-transparent"
                )}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </aside>

        <main className="flex-1 min-w-0">
          <div className="rounded-lg border bg-card text-card-foreground shadow-sm settings-shell">
            <div className="p-6">
              {renderTab()}
            </div>
          </div>
        </main>
      </div>
    </section>
  );
}
