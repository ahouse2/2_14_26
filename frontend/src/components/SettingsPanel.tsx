import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useSettingsContext } from '@/context/SettingsContext';
import { ProviderCatalogEntry, ThemePreference } from '@/types';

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
    updateSettings,
    refreshModelCatalog,
    themePreference,
    setThemePreference,
    loading,
    saving,
    error,
  } = useSettingsContext();
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>('providers');
  const [primaryProvider, setPrimaryProvider] = useState('');
  const [secondaryProvider, setSecondaryProvider] = useState('');
  const [chatModel, setChatModel] = useState('');
  const [embeddingModel, setEmbeddingModel] = useState('');
  const [visionModel, setVisionModel] = useState('');
  const [providerKeys, setProviderKeys] = useState<Record<string, string>>({});
  const [keysToClear, setKeysToClear] = useState<Record<string, boolean>>({});
  const [apiBaseUrls, setApiBaseUrls] = useState<Record<string, string>>({});
  const [localRuntimePaths, setLocalRuntimePaths] = useState<Record<string, string>>({});
  const [moduleOverrides, setModuleOverrides] = useState<ModuleOverrideState>({});
  const [showAdvancedOverrides, setShowAdvancedOverrides] = useState(false);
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

  const providerCatalog = catalog.length > 0 ? catalog : settings?.providers.available ?? [];

  useEffect(() => {
    if (!settings) return;
    setPrimaryProvider(settings.providers.primary ?? '');
    setSecondaryProvider(settings.providers.secondary ?? '');
    const defaults = settings.providers.defaults ?? {};
    setChatModel(defaults['chat'] ?? '');
    setEmbeddingModel(defaults['embeddings'] ?? '');
    setVisionModel(defaults['vision'] ?? '');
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
  }, [settings]);

  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open]);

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
    (provider: ProviderCatalogEntry | undefined, capability: 'chat' | 'embeddings' | 'vision', current: string) => {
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
    setClearCourtListener(false);
    setClearPacerToken(false);
    setClearUnicourtToken(false);
    setClearLacsToken(false);
    setClearCaselawToken(false);
    setClearResearchToken(false);
  };

  const handleThemeChange = (value: ThemePreference) => {
    void setThemePreference(value);
  };

  const providerTab = (
    <form className="settings-form" onSubmit={handleProvidersSubmit}>
      <fieldset disabled={saving || loading}>
        <legend className="sr-only">Provider selection</legend>
        <label>
          Primary provider
          <select value={primaryProvider} onChange={(event) => setPrimaryProvider(event.target.value)}>
            {providerCatalog.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.display_name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Secondary provider
          <select value={secondaryProvider} onChange={(event) => setSecondaryProvider(event.target.value)}>
            <option value="">None</option>
            {providerCatalog
              .filter((entry) => entry.id !== primaryProvider)
              .map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.display_name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Chat model
          <select value={chatModel} onChange={(event) => setChatModel(event.target.value)}>
            {capabilityModels(selectedPrimary, 'chat').map((model) => (
              <option key={model.id} value={model.id}>
                {model.display_name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Embedding model
          <select value={embeddingModel} onChange={(event) => setEmbeddingModel(event.target.value)}>
            {capabilityModels(selectedPrimary, 'embeddings').map((model) => (
              <option key={model.id} value={model.id}>
                {model.display_name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Vision model
          <select value={visionModel} onChange={(event) => setVisionModel(event.target.value)}>
            {capabilityModels(selectedPrimary, 'vision').map((model) => (
              <option key={model.id} value={model.id}>
                {model.display_name}
              </option>
            ))}
          </select>
        </label>
        <div className="settings-subsection">
          <h3>Provider endpoints</h3>
          <p className="settings-hint">
            Configure API base URLs for cloud and local runtimes (OpenRouter, LocalAI, LM Studio, Ollama).
          </p>
          {providerCatalog.map((entry) => (
            <div key={entry.id} className="provider-endpoint">
              <label>
                {entry.display_name} base URL
                <input
                  type="url"
                  placeholder="https://"
                  value={apiBaseUrls[entry.id] ?? ''}
                  onChange={(event) =>
                    setApiBaseUrls((current) => ({ ...current, [entry.id]: event.target.value }))
                  }
                />
              </label>
              <button
                type="button"
                className="link-button"
                onClick={() => handleRefreshModels(entry.id)}
                disabled={refreshingProvider === entry.id || saving || loading}
              >
                {refreshingProvider === entry.id ? 'Refreshing models...' : 'Refresh models'}
              </button>
            </div>
          ))}
        </div>
        <div className="settings-subsection">
          <h3>Local runtime paths</h3>
          <p className="settings-hint">Optional overrides for local runners (llama.cpp, GGUF, Ollama).</p>
          {['ollama', 'llama.cpp', 'gguf-local', 'localai', 'lmstudio'].map((providerId) => {
            const entry = providerCatalog.find((item) => item.id === providerId);
            const label = entry?.display_name ?? providerId;
            return (
              <label key={providerId}>
                {label} path
                <input
                  type="text"
                  value={localRuntimePaths[providerId] ?? ''}
                  placeholder="runtime/path"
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
        <div className="settings-subsection">
          <h3>Module Overrides</h3>
          <p className="settings-hint">
            Option 3: advanced controls for per-module chat/embedding/vision routing.
          </p>
          <button
            type="button"
            className="link-button"
            onClick={() => setShowAdvancedOverrides((current) => !current)}
          >
            {showAdvancedOverrides ? 'Hide advanced overrides' : 'Show advanced overrides'}
          </button>
          {showAdvancedOverrides && (
            <div className="module-overrides-grid">
              {availableModules.map((moduleId) => (
                <article key={moduleId} className="module-override-card">
                  <h4>{moduleId}</h4>
                  {(['chat', 'embeddings', 'vision'] as CapabilityKey[]).map((capability) => {
                    const override = moduleOverrides[moduleId]?.[capability] ?? {
                      provider_id: primaryProvider,
                      model_id: '',
                    };
                    const providerOptions = providerCatalog;
                    const selectedProvider = providerCatalog.find((entry) => entry.id === override.provider_id);
                    const modelOptions = capabilityModels(selectedProvider, capability);
                    return (
                      <div key={`${moduleId}-${capability}`} className="module-override-row">
                        <span>{capability}</span>
                        <select
                          value={override.provider_id}
                          onChange={(event) =>
                            updateModuleOverride(moduleId, capability, {
                              provider_id: event.target.value,
                              model_id: '',
                            })
                          }
                        >
                          {providerOptions.map((entry) => (
                            <option key={entry.id} value={entry.id}>
                              {entry.display_name}
                            </option>
                          ))}
                        </select>
                        <select
                          value={override.model_id}
                          onChange={(event) =>
                            updateModuleOverride(moduleId, capability, { model_id: event.target.value })
                          }
                        >
                          {modelOptions.length === 0 && <option value="">No model</option>}
                          {modelOptions.map((model) => (
                            <option key={model.id} value={model.id}>
                              {model.display_name}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </article>
              ))}
            </div>
          )}
        </div>
        <div className="form-actions">
          <button type="submit" disabled={saving}>
            Save provider preferences
          </button>
        </div>
      </fieldset>
    </form>
  );

  const credentialsTab = (
    <form className="settings-form" onSubmit={handleCredentialsSubmit}>
      <fieldset disabled={saving || loading}>
        <legend className="sr-only">Provider credentials</legend>
        {providerCatalog.map((entry) => (
          <div key={entry.id} className="credentials-field">
            <label>
              {entry.display_name} API key
              <input
                type="password"
                placeholder={providerStatus.get(entry.id) ? 'Stored' : 'Enter API key'}
                value={providerKeys[entry.id] ?? ''}
                onChange={(event) =>
                  setProviderKeys((current) => ({ ...current, [entry.id]: event.target.value }))
                }
              />
            </label>
            {providerStatus.get(entry.id) && (
              <button
                type="button"
                className="link-button"
                onClick={() =>
                  setKeysToClear((current) => ({ ...current, [entry.id]: !current[entry.id] }))
                }
              >
                {keysToClear[entry.id] ? 'Restore' : 'Remove stored key'}
              </button>
            )}
          </div>
        ))}
        <div className="form-actions">
          <button type="submit" disabled={saving}>
            Save credentials
          </button>
        </div>
      </fieldset>
    </form>
  );

  const researchTab = (
    <form className="settings-form" onSubmit={handleResearchSubmit}>
      <fieldset disabled={saving || loading}>
        <legend className="sr-only">Research integrations</legend>
        <label>
          CourtListener token
          <input
            type="password"
            placeholder={serviceStatus.courtlistener ? 'Stored' : 'Enter token'}
            value={courtListenerToken}
            onChange={(event) => setCourtListenerToken(event.target.value)}
          />
        </label>
        {serviceStatus.courtlistener && (
          <button
            type="button"
            className="link-button"
            onClick={() => setClearCourtListener((current) => !current)}
          >
            {clearCourtListener ? 'Keep stored token' : 'Remove stored token'}
          </button>
        )}
        <label>
          PACER API key
          <input
            type="password"
            placeholder={serviceStatus.pacer ? 'Stored' : 'Enter API key'}
            value={pacerToken}
            onChange={(event) => setPacerToken(event.target.value)}
          />
        </label>
        {serviceStatus.pacer && (
          <button
            type="button"
            className="link-button"
            onClick={() => setClearPacerToken((current) => !current)}
          >
            {clearPacerToken ? 'Keep stored key' : 'Remove stored key'}
          </button>
        )}
        <label>
          UniCourt API key
          <input
            type="password"
            placeholder={serviceStatus.unicourt ? 'Stored' : 'Enter API key'}
            value={unicourtToken}
            onChange={(event) => setUnicourtToken(event.target.value)}
          />
        </label>
        {serviceStatus.unicourt && (
          <button
            type="button"
            className="link-button"
            onClick={() => setClearUnicourtToken((current) => !current)}
          >
            {clearUnicourtToken ? 'Keep stored key' : 'Remove stored key'}
          </button>
        )}
        <label>
          LACS credential
          <input
            type="password"
            placeholder={serviceStatus.lacs ? 'Stored' : 'Enter credential'}
            value={lacsToken}
            onChange={(event) => setLacsToken(event.target.value)}
          />
        </label>
        {serviceStatus.lacs && (
          <button
            type="button"
            className="link-button"
            onClick={() => setClearLacsToken((current) => !current)}
          >
            {clearLacsToken ? 'Keep stored credential' : 'Remove stored credential'}
          </button>
        )}
        <label>
          Case.law API key
          <input
            type="password"
            placeholder={serviceStatus.caselaw ? 'Stored' : 'Enter API key'}
            value={caselawToken}
            onChange={(event) => setCaselawToken(event.target.value)}
          />
        </label>
        {serviceStatus.caselaw && (
          <button
            type="button"
            className="link-button"
            onClick={() => setClearCaselawToken((current) => !current)}
          >
            {clearCaselawToken ? 'Keep stored key' : 'Remove stored key'}
          </button>
        )}
        <label>
          Research browser API key
          <input
            type="password"
            placeholder={serviceStatus.research_browser ? 'Stored' : 'Enter API key'}
            value={researchToken}
            onChange={(event) => setResearchToken(event.target.value)}
          />
        </label>
        {serviceStatus.research_browser && (
          <button
            type="button"
            className="link-button"
            onClick={() => setClearResearchToken((current) => !current)}
          >
            {clearResearchToken ? 'Keep stored key' : 'Remove stored key'}
          </button>
        )}
        <div className="form-actions">
          <button type="submit" disabled={saving}>
            Save research credentials
          </button>
        </div>
      </fieldset>
    </form>
  );

  const appearanceTab = (
    <form className="settings-form" onSubmit={(event) => event.preventDefault()}>
      <fieldset disabled={saving || loading}>
        <legend className="sr-only">Theme preference</legend>
        <div className="radio-group">
          {(['system', 'light', 'dark'] as ThemePreference[]).map((value) => (
            <label key={value} className={themePreference === value ? 'active' : ''}>
              <input
                type="radio"
                name="theme-preference"
                value={value}
                checked={themePreference === value}
                onChange={() => handleThemeChange(value)}
              />
              {value === 'system' ? 'Match system' : value === 'light' ? 'Light' : 'Dark'}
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
    <div className="settings-panel">
      <button
        type="button"
        className="settings-trigger"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        ⚙ Settings
      </button>
      {open && (
        <div className="settings-surface" role="dialog" aria-modal="false">
          <header className="settings-header">
            <h2>Application settings</h2>
            {error ? <p className="settings-error">{error}</p> : null}
          </header>
          <div className="settings-body">
            <nav className="settings-tabs" aria-label="Settings categories">
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={activeTab === tab.id ? 'active' : ''}
                  onClick={() => setActiveTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
            <div className="settings-content">{renderTab()}</div>
          </div>
        </div>
      )}
    </div>
  );
}
