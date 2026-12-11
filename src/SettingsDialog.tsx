import { useEffect, useRef, useState } from 'react'
import type { Messages } from './i18n'
import type { Provider, ProviderConfig, Settings } from './settings'

const providerNames: Record<Provider, string> = {
  compatible: 'OpenAI-compatible', gemini: 'Gemini', anthropic: 'Anthropic',
}

function ProviderFields({ title, config, t, update, forget }: {
  title: string; config: ProviderConfig; t: Messages
  update: (config: ProviderConfig) => void; forget: () => void
}) {
  return <fieldset>
    <legend>{title}</legend>
    <label>{t.provider}
      <select value={config.provider} onChange={(event) => update({
        provider: event.target.value as Provider, baseUrl: '', model: '', key: '', remember: false,
      })}>
        {Object.entries(providerNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
    {config.provider === 'compatible' && <label>{t.baseUrl}
      <input value={config.baseUrl} placeholder="https://api.example.com/v1" spellCheck={false}
        onChange={(event) => update({ ...config, baseUrl: event.target.value })} />
      <small>{t.baseHint}</small>
    </label>}
    <label>{t.model}
      <input value={config.model} spellCheck={false} onChange={(event) => update({ ...config, model: event.target.value })} />
    </label>
    <label>{t.key}
      <input type="password" autoComplete="off" value={config.key} onChange={(event) => update({ ...config, key: event.target.value })} />
    </label>
    <div className="row spread">
      <label className="check"><input type="checkbox" checked={config.remember}
        onChange={(event) => update({ ...config, remember: event.target.checked })} />{t.remember}</label>
      <button type="button" onClick={forget}>{t.forget}</button>
    </div>
  </fieldset>
}

export function SettingsDialog({ settings, t, onSave, onClose, onForget }: {
  settings: Settings; t: Messages; onSave: (settings: Settings) => void; onClose: () => void
  onForget: (slot: 'primary' | 'secondary') => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(settings)
  useEffect(() => { dialog.current?.showModal() }, [])
  const forget = (slot: 'primary' | 'secondary') => {
    setDraft((current) => ({ ...current, [slot]: { ...current[slot], key: '', remember: false } }))
    onForget(slot)
  }
  return <dialog ref={dialog} onClose={onClose} aria-labelledby="settings-title">
    <form onSubmit={(event) => { event.preventDefault(); onSave(draft) }}>
      <div className="row spread"><h2 id="settings-title">{t.settings}</h2><button type="button" onClick={onClose}>{t.close}</button></div>
      <p className="muted">{t.keyNote}</p>
      <ProviderFields title={t.primary} config={draft.primary} t={t}
        update={(primary) => setDraft({ ...draft, primary })} forget={() => forget('primary')} />
      <label className="check cross-toggle"><input type="checkbox" checked={draft.crossCheck}
        onChange={(event) => setDraft({ ...draft, crossCheck: event.target.checked })} />{t.crossCheck}</label>
      {draft.crossCheck && <ProviderFields title={t.secondary} config={draft.secondary} t={t}
        update={(secondary) => setDraft({ ...draft, secondary })} forget={() => forget('secondary')} />}
      <button className="primary" type="submit">{t.save}</button>
    </form>
  </dialog>
}
