export type Provider = 'compatible' | 'gemini' | 'anthropic'
export type Language = 'en' | 'zh'
export type ProviderConfig = { provider: Provider; baseUrl: string; model: string; key: string; remember: boolean }
export type Settings = { primary: ProviderConfig; secondary: ProviderConfig; crossCheck: boolean }
export const settingsKey = 'claimaudit-settings'
export const languageKey = 'claimaudit-language'
export const modelDefaults: Record<Provider, Pick<ProviderConfig, 'baseUrl' | 'model'>> = {
  compatible: { baseUrl: '', model: '' },
  gemini: { baseUrl: '', model: '' },
  anthropic: { baseUrl: '', model: '' },
}

export function defaultSettings(): Settings {
  return {
    primary: { provider: 'compatible', ...modelDefaults.compatible, key: '', remember: false },
    secondary: { provider: 'gemini', ...modelDefaults.gemini, key: '', remember: false },
    crossCheck: false,
  }
}

function readConfig(input: unknown, fallback: ProviderConfig): ProviderConfig {
  if (!input || typeof input !== 'object') return fallback
  const value = input as Partial<ProviderConfig>
  const provider = value.provider && Object.hasOwn(modelDefaults, value.provider) ? value.provider : fallback.provider
  const remember = value.remember === true
  return {
    provider,
    baseUrl: typeof value.baseUrl === 'string' ? value.baseUrl : '',
    model: typeof value.model === 'string' ? value.model : '',
    key: remember && typeof value.key === 'string' ? value.key : '',
    remember,
  }
}

export function loadSettings(): Settings {
  const defaults = defaultSettings()
  try {
    const value = JSON.parse(localStorage.getItem(settingsKey) ?? 'null')
    return value ? {
      primary: readConfig(value.primary, defaults.primary),
      secondary: readConfig(value.secondary, defaults.secondary),
      crossCheck: value.crossCheck === true,
    } : defaults
  } catch { return defaults }
}

export function saveSettings(settings: Settings) {
  const forStorage = (config: ProviderConfig) => ({ ...config, key: config.remember ? config.key : '' })
  localStorage.setItem(settingsKey, JSON.stringify({
    ...settings,
    primary: forStorage(settings.primary),
    secondary: forStorage(settings.secondary),
  }))
}

export function loadLanguage(): Language {
  try { return localStorage.getItem(languageKey) === 'zh' ? 'zh' : 'en' } catch { return 'en' }
}
