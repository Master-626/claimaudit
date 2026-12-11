import { useEffect, useRef, useState } from 'react'
import type { MessageKey, Messages } from './i18n'
import { configurationErrors, credentialDestination, endpoint, providerIdentity } from './providers'
import { slots, withoutKey, type Provider, type ProviderConfig, type Settings, type Slot } from './settings'

type Errors = ReturnType<typeof configurationErrors>

function ProviderFields({ slot, title, config, errors, t, update, forget }: {
  slot: Slot; title: string; config: ProviderConfig; errors: Errors; t: Messages
  update: (config: ProviderConfig) => void; forget: () => void
}) {
  const providerNames = { compatible: t.compatible, gemini: 'Gemini', anthropic: 'Anthropic' }
  let target = ''
  if (config.provider === 'compatible' || config.model.trim()) {
    try { target = endpoint(config) } catch { /* Invalid URLs have their own field error. */ }
  }
  const attributes = (name: keyof Errors) => ({
    id: slot + '-' + name, 'aria-invalid': Boolean(errors[name]),
    'aria-describedby': [name === 'baseUrl' && slot + '-url-hint', errors[name] && slot + '-' + name + '-error'].filter(Boolean).join(' ') || undefined,
  })
  const error = (name: keyof Errors) => {
    const message = errors[name]
    return message && <small className="field-error" id={slot + '-' + name + '-error'}>{t[message]}</small>
  }
  return <fieldset>
    <legend>{title}</legend>
    <label>{t.provider}
      <select value={config.provider} onChange={(event) => update(withoutKey({
        provider: event.target.value as Provider, baseUrl: '', model: '', key: '', remember: false,
      }))}>
        {Object.entries(providerNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
    {config.provider === 'compatible' && <div>
      <label htmlFor={slot + '-baseUrl'}>{t.baseUrl}</label>
      <input {...attributes('baseUrl')} value={config.baseUrl} placeholder="https://api.example.com/v1" spellCheck={false}
        onChange={(event) => {
          const next = { ...config, baseUrl: event.target.value }
          update(credentialDestination(config) === credentialDestination(next) ? next : withoutKey(next))
        }} />
      <small id={slot + '-url-hint'}>{t.baseHint}</small>
      {error('baseUrl')}
    </div>}
    {target && <p className="muted endpoint">{t.requestUrl} <code>{target}</code></p>}
    <label htmlFor={slot + '-model'}>{t.model}</label>
    <input {...attributes('model')} value={config.model} spellCheck={false} onChange={(event) => update({ ...config, model: event.target.value })} />
    {error('model')}
    <label htmlFor={slot + '-key'}>{t.key}</label>
    <input {...attributes('key')} type="password" autoComplete="off" value={config.key} onChange={(event) => update({ ...config, key: event.target.value })} />
    {error('key')}
    {config.provider === 'compatible' && <small>{t.destinationHint}</small>}
    <div className="row spread">
      <label className="check"><input type="checkbox" checked={config.remember} aria-describedby={slot + '-remember'}
        onChange={(event) => update({ ...config, remember: event.target.checked })} />{t.remember}</label>
      <button type="button" onClick={forget}>{t.forget}</button>
    </div>
    <small id={slot + '-remember'}>{t.originNote}</small>
  </fieldset>
}

export function SettingsDialog({ settings, credentialChanges, t, onSave, onClose, onForget }: {
  settings: Settings; credentialChanges: Record<Slot, number>; t: Messages; onSave: (settings: Settings) => Promise<boolean>; onClose: () => void
  onForget: (slot: Slot) => Promise<boolean>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(settings)
  const [source, setSource] = useState(credentialChanges)
  const [message, setMessage] = useState<MessageKey>()
  const [working, setWorking] = useState(false)
  const status = useRef<HTMLParagraphElement>(null)
  const focusStatus = useRef(false)
  const [validated, setValidated] = useState(false)
  if (source !== credentialChanges) {
    const next = { ...draft }
    for (const slot of slots) {
      if (source[slot] !== credentialChanges[slot]) {
        next[slot] = withoutKey(draft[slot])
        setMessage('settingsChanged')
      }
    }
    setSource(credentialChanges)
    setDraft(next)
  }
  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    if (!working && focusStatus.current) {
      focusStatus.current = false
      status.current?.focus()
    }
  }, [working])
  const errors = {
    primary: configurationErrors(draft.primary, Boolean(draft.primary.key.trim() || draft.primary.baseUrl.trim() || draft.primary.model.trim())),
    secondary: draft.crossCheck ? configurationErrors(draft.secondary, true) : {},
  }
  if (!settings.primary.key && !draft.primary.key) delete errors.primary.key
  if (draft.crossCheck && !Object.keys(errors.primary).length && !Object.keys(errors.secondary).length &&
    draft.primary.key.trim() && providerIdentity(draft.primary) === providerIdentity(draft.secondary)) errors.secondary.model = 'duplicateProvider'

  const close = () => dialog.current?.close()
  const forget = async (slot: Slot) => {
    if (working) return
    focusStatus.current = true
    setWorking(true)
    setDraft((current) => ({
      ...current, [slot]: withoutKey(current[slot]),
      crossCheck: slot === 'secondary' ? false : current.crossCheck,
    }))
    setValidated(false)
    setMessage(await onForget(slot) ? slot === 'secondary' ? 'secondaryForgotten' : 'forgotten' :
      slot === 'secondary' ? 'secondaryForgetFailed' : 'forgetFailed')
    setWorking(false)
  }
  return <dialog ref={dialog} onClose={onClose} onCancel={(event) => { event.preventDefault(); if (!working) close() }} aria-labelledby="settings-title">
    <form aria-busy={working} onSubmit={async (event) => {
      event.preventDefault()
      if (working) return
      for (const slot of slots) {
        const first = Object.keys(errors[slot])[0]
        if (first) {
          setValidated(true)
          dialog.current?.querySelector<HTMLElement>('#' + slot + '-' + first)?.focus()
          return
        }
      }
      setWorking(true)
      if (await onSave(draft)) close()
      else {
        focusStatus.current = true
        setMessage('settingsChanged')
        setWorking(false)
      }
    }}>
      <div className="row spread"><h2 id="settings-title">{t.settings}</h2><button type="button" disabled={working} onClick={close}>{t.close}</button></div>
      <p className="muted">{t.keyNote}</p>
      <p role="status" ref={status} tabIndex={-1}>{message && t[message]}</p>
      <fieldset className="settings-fields" disabled={working}>
        <ProviderFields slot="primary" title={t.primary} config={draft.primary} errors={validated ? errors.primary : {}} t={t}
          update={(primary) => setDraft({ ...draft, primary })} forget={() => forget('primary')} />
        <label className="check cross-toggle"><input type="checkbox" checked={draft.crossCheck}
          onChange={(event) => setDraft({ ...draft, crossCheck: event.target.checked })} />{t.crossCheck}</label>
        {draft.crossCheck && <>
          <p className="muted">{t.independence}</p>
          <ProviderFields slot="secondary" title={t.secondary} config={draft.secondary} errors={validated ? errors.secondary : {}} t={t}
            update={(secondary) => setDraft({ ...draft, secondary })} forget={() => forget('secondary')} />
        </>}
        <button className="primary" type="submit">{t.save}</button>
      </fieldset>
    </form>
  </dialog>
}
