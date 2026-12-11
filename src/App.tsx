import { useEffect, useRef, useState } from 'react'
import { completion, currentComparison, highestSeverity, reviewState, severities, splitClaims, statuses, type Claim, type Review, type Run, type Status } from './audit'
import { demoClaims, sampleLanguage, samples } from './demo'
import { errorKey, languages, type MessageKey, type Messages } from './i18n'
import { auditBatches, configurationErrors, providerIdentity, requestAudit } from './providers'
import { exportCsv, exportJson, exportMarkdown } from './report'
import { credentialChanged, languageKey, loadLanguage, loadSettings, readSettings, saveSettings, settingsKey, slots, updateStoredSettings, withoutKey, type Settings, type Slot } from './settings'
import { SettingsDialog } from './SettingsDialog'

function ReviewDetails({ review, t, lang }: { review: Review; t: Messages; lang?: string }) {
  return <>
    <p lang={lang}>{review.summary}</p>
    {!review.findings.length && <p className="muted">{t.clear}</p>}
    {review.findings.map((finding, index) => <div className="finding" key={index}>
      <div className="row"><span className={`badge ${finding.severity}`}>{t[finding.severity]}</span><span className="chip">{t[finding.type]}</span></div>
      <p lang={lang}>{finding.issue}</p>
      <p className="fix"><strong>{t.fix}</strong> <span lang={lang}>{finding.fix}</span></p>
    </div>)}
  </>
}

export default function App() {
  const [language, setLanguage] = useState(loadLanguage)
  const [settings, setSettings] = useState(loadSettings)
  const t = languages[language]
  const demo = !settings.primary.key.trim()
  const [draft, setDraft] = useState(() => demo ? samples[language] : '')
  const [fixtureSet, setFixtureSet] = useState(demo)
  const [draftLanguage, setDraftLanguage] = useState(demo ? language : undefined)
  const [claims, setClaims] = useState<Claim[]>(() => demo ? demoClaims(language) : [])
  const [showSettings, setShowSettings] = useState(false)
  const [severity, setSeverity] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [notice, setNotice] = useState<MessageKey>()
  const [localNotice, setLocalNotice] = useState<{ id: number; message: MessageKey }>()
  const [progress, setProgress] = useState<{ claimId?: number; batch: number; batches: number; provider: Slot; completed: number; total: number }>()
  const [credentialChanges, setCredentialChanges] = useState({ primary: 0, secondary: 0 })
  const storage = useRef(settings)
  const currentSettings = useRef(settings)
  const serial = useRef(0)
  const opener = useRef<HTMLButtonElement>(null)
  const auditButton = useRef<HTMLButtonElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const filters = useRef<HTMLSelectElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const [busy, setBusy] = useState(false)
  const active = useRef<AbortController | null>(null)

  useEffect(() => {
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en'
  }, [language])
  useEffect(() => () => active.current?.abort(), [])

  function replaceClaims(next: Claim[], fixtures = false) {
    setClaims(next)
    setFixtureSet(fixtures)
    setSeverity('all')
    setStatusFilter('all')
    setLocalNotice(undefined)
  }

  function applySettings(next: Settings) {
    currentSettings.current = next
    setSettings(next)
    if (next.primary.key.trim() && fixtureSet) replaceClaims(splitClaims(draft))
  }

  function syncStorage(current: Settings) {
    const changed = slots.filter((slot) => credentialChanged(storage.current[slot], current[slot]) ||
      storage.current.revocations?.[slot] !== current.revocations?.[slot])
    storage.current = current
    if (!changed.length) return false
    const next = { ...currentSettings.current, revocations: current.revocations }
    for (const slot of changed) {
      next[slot] = current[slot].key ? current[slot] : withoutKey(next[slot])
    }
    setCredentialChanges((counts) => ({
      primary: counts.primary + Number(changed.includes('primary')),
      secondary: counts.secondary + Number(changed.includes('secondary')),
    }))
    active.current?.abort()
    applySettings(next)
    return true
  }

  useEffect(() => {
    function storageEvent(event: StorageEvent) {
      if (event.key !== null && event.key !== settingsKey) return
      if (event.storageArea && event.storageArea !== localStorage) return
      try { syncStorage(readSettings()) } catch { setNotice('storageError') }
    }
    window.addEventListener('storage', storageEvent)
    return () => window.removeEventListener('storage', storageEvent)
  })

  useEffect(() => {
    if (!busy && returnFocus.current) {
      const target = returnFocus.current
      returnFocus.current = null
      if (document.activeElement === document.body || document.activeElement === target) {
        (target.isConnected ? target : filters.current)?.focus()
      }
    }
  }, [busy])

  function toggleLanguage() {
    const next = language === 'en' ? 'zh' : 'en'
    setLanguage(next)
    try { localStorage.setItem(languageKey, next) } catch { setNotice('storageError') }
    if (fixtureSet && draftLanguage) {
      setDraft(samples[next])
      setDraftLanguage(next)
      const sample = demoClaims(next)
      setClaims((current) => current.map((claim, index) => ({
        ...claim, text: sample[index].text, primary: claim.primary ? sample[index].primary : undefined,
        run: claim.run && { ...claim.run, language: next },
        primaryRun: claim.primaryRun && { ...claim.primaryRun, language: next },
      })))
    }
  }

  async function persist(next: Settings) {
    function stale() {
      const latest = currentSettings.current
      return slots.some((slot) => credentialChanged(settings[slot], latest[slot]) ||
        settings.revocations?.[slot] !== latest.revocations?.[slot])
    }
    try {
      const saved = await updateStoredSettings(() => {
        if (syncStorage(readSettings())) return false
        // A storage event may already have updated state while the lock was pending.
        if (stale()) return false
        const updated = { ...next, revocations: currentSettings.current.revocations }
        saveSettings(updated)
        storage.current = loadSettings()
        applySettings(updated)
        return true
      })
      if (!saved) return false
      setNotice('saved')
    } catch {
      // Keep user-entered keys usable if persistence is unavailable.
      if (stale()) return false
      applySettings(next)
      setNotice('storageError')
    }
    return true
  }

  async function forget(slot: Slot) {
    const disable = (current: Settings) => ({
      ...current, [slot]: withoutKey(current[slot]),
      crossCheck: slot === 'secondary' ? false : current.crossCheck,
    })
    applySettings(disable(currentSettings.current))
    try {
      await updateStoredSettings(() => {
        const saved = readSettings()
        const token = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
        const revocations = { ...saved.revocations, [slot]: token }
        const storedNext = { ...disable(saved), revocations }
        saveSettings(storedNext)
        // Record only this slot so unrelated credential changes still get synchronized.
        storage.current = {
          ...storage.current, [slot]: storedNext[slot],
          revocations: { ...storage.current.revocations, [slot]: token },
        }
        applySettings({ ...disable(currentSettings.current), revocations: { ...currentSettings.current.revocations, [slot]: token } })
      })
      setNotice(slot === 'secondary' ? 'secondaryForgotten' : 'forgotten')
      return true
    } catch { return false }
  }

  function loadSample() {
    setDraft(samples[language])
    setDraftLanguage(language)
    replaceClaims(demo ? demoClaims(language) : splitClaims(samples[language]), demo)
    setNotice(undefined)
  }

  function split() {
    const result = splitClaims(draft)
    replaceClaims(result)
    setNotice(result.length ? 'splitDone' : 'emptyDraft')
  }

  function reviewWithDecision(claim: Claim, slot: Slot, review: Review) {
    const findings = (value?: Review) => JSON.stringify(value?.findings.map((finding) => JSON.stringify(finding)).sort() ?? [])
    const unchanged = findings(claim[slot]) === findings(review)
    return { ...claim, [slot]: review, status: unchanged ? claim.status : 'pending' as const }
  }

  function changeStatus(id: number, status: Status, button: HTMLButtonElement) {
    const card = button.closest('li')
    if (statusFilter !== 'all' && statusFilter !== status) filters.current?.focus()
    else card?.querySelector('h3')?.focus()
    setClaims((current) => current.map((claim) => claim.id === id ? { ...claim, status } : claim))
  }

  const primaryError = Object.values(configurationErrors(settings.primary, true))[0]
  const crossCheck = settings.crossCheck && !primaryError && !Object.keys(configurationErrors(settings.secondary, true)).length &&
    providerIdentity(settings.primary) !== providerIdentity(settings.secondary)
  const primaryOnly = !demo && settings.crossCheck && !crossCheck

  async function audit(id?: number, button?: HTMLButtonElement) {
    if (active.current) return
    const notify = (message: MessageKey) => id === undefined ? setNotice(message) : setLocalNotice({ id, message })
    setNotice(undefined)
    setLocalNotice(undefined)
    function credentialError() {
      try { if (syncStorage(readSettings())) return 'settingsChanged' }
      catch {
        if (slots.some((slot) => settings[slot].remember && settings[slot].key)) return 'credentialStorageError'
      }
    }
    const initialError = credentialError()
    if (initialError) { notify(initialError); return }
    const existing = claims.length ? claims : splitClaims(draft)
    const targets = id === undefined ? existing : existing.filter((claim) => claim.id === id)
    if (!targets.length) { notify('emptyDraft'); return }
    if (!claims.length) replaceClaims(existing)
    const run: Run = { id: ++serial.current, language, time: new Date().toISOString(), mode: demo ? 'demo' : 'live' }
    if (demo) {
      const source = sampleLanguage(draft)
      if (!source) { notify('demoCustom'); return }
      const reviewed = demoClaims(source, language)
      const fixtures = fixtureSet ? existing : splitClaims(draft)
      setFixtureSet(true)
      setDraftLanguage(source)
      if (!fixtureSet) { setSeverity('all'); setStatusFilter('all') }
      setClaims(fixtures.map((claim) => id === undefined || claim.id === id ? {
        ...reviewWithDecision(claim, 'primary', reviewed[claim.id - 1].primary), run, primaryRun: run, primaryStage: 'done',
      } : claim))
      notify('complete')
      return
    }

    const { primary, secondary } = settings
    if (primaryError) { notify(primaryError); return }
    const describe = ({ provider, model }: Settings[Slot]) => ({ provider, model: model.trim() })
    run.primary = describe(primary)
    if (crossCheck) run.secondary = describe(secondary)
    if (primaryOnly) run.secondaryUnavailable = true
    const controller = new AbortController()
    active.current = controller
    returnFocus.current = button ?? auditButton.current
    setBusy(true)
    const batches = auditBatches(targets)
    const ids = new Set(targets.map((claim) => claim.id))
    setClaims(existing.map((claim) => ids.has(claim.id) ? {
      ...claim, run, error: undefined, crossError: undefined, primaryStage: 'waiting',
      secondaryStage: crossCheck ? 'waiting' : primaryOnly || claim.secondary ? 'skipped' : undefined,
    } : claim))
    let completed = 0
    let crossFailed = false
    const check = async (slot: Slot, batch: Claim[], index: number) => {
      if (controller.signal.aborted) throw new Error('cancelled')
      const error = credentialError()
      if (error) throw new Error(error)
      setProgress({ claimId: id, batch: index + 1, batches: batches.length, provider: slot, completed, total: targets.length })
      const result = await requestAudit(settings[slot], batch, language, controller.signal)
      if (controller.signal.aborted) throw new Error('cancelled')
      setClaims((current) => current.map((claim) => {
        const review = result.get(claim.id)
        if (!review) return claim
        const updated = { ...reviewWithDecision(claim, slot, review), [slot + 'Stage']: 'done', [slot + 'Run']: run }
        if (slot === 'primary' && !crossCheck) {
          return {
            ...updated, secondary: undefined, secondaryRun: undefined, secondaryStage: primaryOnly ? 'skipped' : undefined,
            status: claim.secondary?.findings.length ? 'pending' : updated.status,
          }
        }
        return updated
      }))
    }
    let batch = batches[0]
    try {
      for (const [index, next] of batches.entries()) {
        batch = next
        await check('primary', batch, index)
        if (crossCheck) {
          try { await check('secondary', batch, index) }
          catch (error) {
            if (controller.signal.aborted) throw error
            crossFailed = true
            const code = errorKey(error)
            const failed = new Set(batch.map(({ id }) => id))
            setClaims((current) => current.map((claim) => failed.has(claim.id)
              ? { ...claim, secondaryStage: 'failed', crossError: code } : claim))
          }
        }
        completed += batch.length
      }
      notify(crossFailed ? 'crossFailed' : 'complete')
    } catch (error) {
      const code = controller.signal.aborted ? 'cancelled' : errorKey(error)
      const failed = new Set(batch.map(({ id }) => id))
      setClaims((current) => current.map((claim) => {
        if (!ids.has(claim.id)) return claim
        const interrupted = code === 'cancelled' ? 'cancelled' : 'skipped'
        const primaryFailed = code !== 'cancelled' && failed.has(claim.id) && claim.primaryStage === 'waiting'
        return {
          ...claim, primaryStage: primaryFailed ? 'failed' : claim.primaryStage === 'waiting' ? interrupted : claim.primaryStage,
          secondaryStage: claim.secondaryStage === 'waiting' ? interrupted : claim.secondaryStage,
          error: primaryFailed ? code : undefined,
        }
      }))
      notify(code)
    } finally {
      if (document.activeElement === cancelButton.current) returnFocus.current = auditButton.current
      active.current = null
      setProgress(undefined)
      setBusy(false)
    }
  }

  async function exportReport(format: 'md' | 'json' | 'csv', copy: boolean) {
    const mode = fixtureSet || (demo && !claims.some((claim) => claim.run?.mode === 'live')) ? 'demo' : 'live'
    const content = format === 'md' ? exportMarkdown(claims, t, mode, language)
      : format === 'json' ? exportJson(claims, mode, language) : exportCsv(claims, t)
    if (copy) {
      try { await navigator.clipboard.writeText(content); setNotice('copied') }
      catch { setNotice('copyError') }
      return
    }
    const mime = format === 'md' ? 'text/markdown;charset=utf-8'
      : format === 'json' ? 'application/json' : 'text/csv;charset=utf-8'
    const url = URL.createObjectURL(new Blob([format === 'csv' ? '\uFEFF' + content : content], { type: mime }))
    const link = document.createElement('a')
    link.href = url
    link.download = `claimaudit-report.${format}`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const visible = claims.filter((claim) => (severity === 'all' || claim.primary?.findings.some((finding) => finding.severity === severity) ||
    claim.secondary?.findings.some((finding) => finding.severity === severity)) && (statusFilter === 'all' || claim.status === statusFilter))
  const reviewed = claims.filter((claim) => claim.primary && (!claim.run || claim.primaryStage === 'done')).length
  const reportState = completion(claims)
  const checking = progress && settings[progress.provider]
  const providerLabel = checking && { compatible: t.compatible, gemini: 'Gemini', anthropic: 'Anthropic' }[checking.provider]
  const progressText = progress && t.progress.replace('{batch}', String(progress.batch)).replace('{batches}', String(progress.batches))
    .replace('{provider}', t[progress.provider] + ' (' + providerLabel + ')').replace('{completed}', String(progress.completed)).replace('{total}', String(progress.total))
  const claimAction = (action: MessageKey, id: number) => t[action] + ' · ' + t.claim + ' ' + id
  const stageLabel = (stage: Claim['primaryStage']) => stage ? t[stage === 'cancelled' ? 'cancelledStage' : stage] : ''
  const issues = claims.reduce((count, claim) => count + (claim.primary?.findings.length ?? 0) + (claim.secondary?.findings.length ?? 0), 0)

  return <div className="shell">
    <header className="row spread page-header">
      <div className="row brand">
        <svg aria-hidden="true" width="40" height="40" viewBox="0 0 40 40" fill="none">
          <rect width="40" height="40" rx="11" fill="#24644f" />
          <path d="M15 9h-2a4 4 0 0 0-4 4v14a4 4 0 0 0 4 4h2m10-22h2a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4h-2m-10-11 4 4 7-8" stroke="#edfff6" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <h1>ClaimAudit</h1>
      </div>
      <div className="row">
        <button disabled={busy} onClick={toggleLanguage} lang={language === 'en' ? 'zh-CN' : 'en'}>{language === 'en' ? '中文' : 'English'}</button>
        <button ref={opener} disabled={busy} onClick={() => setShowSettings(true)}>{t.settings}</button>
      </div>
    </header>
    <main>
      <p className="tagline">{t.tagline}</p>
      {demo && <aside className="demo row spread">
        <div><strong>{t.demo}</strong><p>{t.demoNote}</p></div>
        <button disabled={busy} onClick={loadSample}>{t.loadSample}</button>
      </aside>}
      <div className="workspace">
        <div className="editor">
          <section className="panel">
            <h2><label htmlFor="draft">{t.draft}</label></h2>
            <p id="draft-hint" className="muted">{t.draftHint}</p>
            <textarea id="draft" value={draft} placeholder={t.placeholder} aria-describedby="draft-hint" disabled={busy}
              onChange={(event) => { setDraft(event.target.value); setDraftLanguage(sampleLanguage(event.target.value)); replaceClaims([]); setNotice(undefined) }} />
            <div className="row controls">
              <button disabled={busy} onClick={split}>{t.split}</button>
              <button ref={auditButton} className="primary" disabled={busy} onClick={() => void audit()}>{t.audit}</button>
              {busy && <button ref={cancelButton} className="cancel-audit" onClick={() => active.current?.abort()}>{t.cancel}</button>}
            </div>
            <p role="status" className="notice">{progressText ?? (notice && t[notice])}</p>
            {primaryOnly && <p className="muted">{t.secondaryUnavailable}</p>}
          </section>
          <section className="panel">
            <h2>{t.export}</h2><p className="muted">{t.exportNote}</p>
            <div className="export-grid">
              <button disabled={!claims.length || busy} onClick={() => void exportReport('md', false)}>{t.downloadMd}</button>
              <button disabled={!claims.length || busy} onClick={() => void exportReport('md', true)}>{t.copyMd}</button>
              <button disabled={!claims.length || busy} onClick={() => void exportReport('json', false)}>{t.downloadJson}</button>
              <button disabled={!claims.length || busy} onClick={() => void exportReport('json', true)}>{t.copyJson}</button>
              <button disabled={!claims.length || busy} onClick={() => void exportReport('csv', false)}>{t.downloadCsv}</button>
              <button disabled={!claims.length || busy} onClick={() => void exportReport('csv', true)}>{t.copyCsv}</button>
            </div>
          </section>
        </div>
        <section className="panel results" aria-labelledby="review-title">
          <h2 id="review-title">{t.review}</h2>
          {demo && claims.some((claim) => claim.run?.mode === 'live') && <p className="muted">{t.live}</p>}
          {(reportState === 'partial' || reportState === 'mixed') && <p className="muted">{t[reportState]}</p>}
          <dl className="counts">
            <div><dt>{t.claims}</dt><dd>{claims.length}</dd></div>
            <div><dt>{t.reviewed}</dt><dd>{reviewed}</dd></div>
            <div><dt>{t.issues}</dt><dd>{issues}</dd></div>
          </dl>
          <div className="filters">
            <label>{t.severity}<select ref={filters} value={severity} onChange={(event) => setSeverity(event.target.value)}>
              <option value="all">{t.all}</option>{severities.map((value) => <option value={value} key={value}>{t[value]}</option>)}
            </select></label>
            <label>{t.status}<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="all">{t.all}</option>{statuses.map((value) => <option value={value} key={value}>{t[value]}</option>)}
            </select></label>
          </div>
          <div className="row spread">
            <p className="muted">{t.visibleCount.replace('{visible}', String(visible.length)).replace('{total}', String(claims.length))}</p>
            {(severity !== 'all' || statusFilter !== 'all') && <button onClick={() => {
              filters.current?.focus()
              setSeverity('all')
              setStatusFilter('all')
            }}>{t.clearFilters}</button>}
          </div>
          {!visible.length && <p className="empty muted">{claims.length ? t.noMatches : t.empty}</p>}
          <ol className="claim-list">
            {visible.map((claim) => {
              const level = highestSeverity({ summary: '', findings: [...(claim.primary?.findings ?? []), ...(claim.secondary?.findings ?? [])] })
              const match = currentComparison(claim)
              return <li key={claim.id} className="claim">
                <div className="row spread claim-meta">
                  <span>{t.claim} {claim.id}</span>
                  <div className="row">{level && <span className={`badge ${level}`}>{t[level]}</span>}<span className="chip">{t[claim.status]}</span></div>
                </div>
                <h3 tabIndex={-1} lang={draftLanguage}>{claim.text}</h3>
                {claim.primaryStage && <p className="muted">{t.primary} · {t[reviewState(claim.primary, claim.primaryStage)]} · {stageLabel(claim.primaryStage)}</p>}
                {claim.secondaryStage && <p className="muted">{t.secondary} · {t[reviewState(claim.secondary, claim.secondaryStage)]} · {stageLabel(claim.secondaryStage)}</p>}
                {claim.error && <p className="muted">{t[claim.error]}</p>}
                {!claim.primary && !claim.primaryStage && <p className="muted">{t.unchecked}</p>}
                {claim.primary && <ReviewDetails review={claim.primary} t={t} lang={claim.primaryRun?.language ?? (fixtureSet ? language : undefined)} />}
                {match && <p className="muted"><strong>{t[match]}</strong> · {t.comparisonNote}</p>}
                {claim.secondary && <details className="second-review">
                  <summary>{t.secondary}</summary>
                  <ReviewDetails review={claim.secondary} t={t} lang={claim.secondaryRun?.language} />
                </details>}
                {claim.crossError && <p className="muted">{t.crossFailed} {t[claim.crossError]}</p>}
                <p role="status" className="muted notice">{localNotice?.id === claim.id ? t[localNotice.message] :
                  progress?.claimId === claim.id ? t.running : ''}</p>
                <div className="row claim-actions">
                  <button aria-label={claimAction('accept', claim.id)} disabled={busy || claim.status === 'accepted'}
                    onClick={(event) => changeStatus(claim.id, 'accepted', event.currentTarget)}>{t.accept}</button>
                  <button aria-label={claimAction('ignore', claim.id)} disabled={busy || claim.status === 'ignored'}
                    onClick={(event) => changeStatus(claim.id, 'ignored', event.currentTarget)}>{t.ignore}</button>
                  {claim.status !== 'pending' && <button aria-label={claimAction('reset', claim.id)} disabled={busy}
                    onClick={(event) => changeStatus(claim.id, 'pending', event.currentTarget)}>{t.reset}</button>}
                  <button aria-label={claimAction(claim.primary ? 'recheck' : 'check', claim.id)} disabled={busy}
                    onClick={(event) => void audit(claim.id, event.currentTarget)}>{claim.primary ? t.recheck : t.check}</button>
                </div>
              </li>
            })}
          </ol>
        </section>
      </div>
    </main>
    <footer><p>{t.privacy}</p><p>{t.disclaimer}</p></footer>
    {showSettings && <SettingsDialog settings={settings} credentialChanges={credentialChanges} t={t} onClose={() => {
      setShowSettings(false)
      opener.current?.focus()
    }} onSave={persist} onForget={forget} />}
  </div>
}
