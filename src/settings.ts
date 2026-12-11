export type Provider = 'compatible' | 'gemini' | 'anthropic'
export type Language = 'en' | 'zh'
export type ProviderConfig = { provider: Provider; baseUrl: string; model: string; key: string; remember: boolean }
export type Settings = { primary: ProviderConfig; secondary: ProviderConfig; crossCheck: boolean; revocations?: Partial<Record<Slot, string>> }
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

export const slots = ['primary', 'secondary'] as const
export type Slot = typeof slots[number]

export function readSettings(): Settings {
  const defaults = defaultSettings()
  const raw = localStorage.getItem(settingsKey)
  try {
    const value = JSON.parse(raw ?? 'null')
    return value ? {
      primary: readConfig(value.primary, defaults.primary),
      secondary: readConfig(value.secondary, defaults.secondary),
      crossCheck: value.crossCheck === true,
      ...((value.revocations && typeof value.revocations === 'object') ? {
        revocations: Object.fromEntries(slots.flatMap((slot) =>
          typeof value.revocations[slot] === 'string' ? [[slot, value.revocations[slot]]] : [])),
      } : {}),
    } : defaults
  } catch { return defaults }
}

export function loadSettings(): Settings {
  try { return readSettings() } catch { return defaultSettings() }
}

export function credentialChanged(previous: ProviderConfig, next: ProviderConfig) {
  return previous.key !== next.key || (Boolean(next.key) &&
    (previous.provider !== next.provider || previous.baseUrl !== next.baseUrl))
}

export function withoutKey(config: ProviderConfig): ProviderConfig {
  return { ...config, key: '', remember: false }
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


// Serialize the credential read/modify/write with Forget in other tabs on secure origins.
export async function updateStoredSettings<T>(update: () => T): Promise<T> {
  return navigator.locks ? navigator.locks.request(settingsKey, () => Promise.resolve(update())) : update()
}
