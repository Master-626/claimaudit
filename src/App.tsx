import { useEffect, useRef, useState } from 'react'
import { comparison, highestSeverity, severities, splitClaims, statuses, type Claim, type Review, type Status } from './audit'
import { demoClaims, sampleLanguage, samples } from './demo'
import { errorKey, languages, type Messages } from './i18n'
import { endpoint, providerIdentity, requestAudit } from './providers'
import { exportJson, exportMarkdown } from './report'
import { languageKey, loadLanguage, loadSettings, saveSettings, type Settings } from './settings'
import { SettingsDialog } from './SettingsDialog'

function ReviewDetails({ review, t }: { review: Review; t: Messages }) {
  return <>
    <p>{review.summary}</p>
    {!review.findings.length && <p className="muted">{t.clear}</p>}
    {review.findings.map((finding, index) => <div className="finding" key={index}>
      <div className="row"><span className={`badge ${finding.severity}`}>{t[finding.severity]}</span><span className="chip">{t[finding.type]}</span></div>
      <p>{finding.issue}</p>
      <p className="fix"><strong>{t.fix}</strong> {finding.fix}</p>
    </div>)}
  </>
}

export default function App() {
  const [language, setLanguage] = useState(loadLanguage)
  const [settings, setSettings] = useState(loadSettings)
  const t = languages[language]
  const demo = !settings.primary.key.trim()
  const [draft, setDraft] = useState(() => demo ? samples[language] : '')
  const [claims, setClaims] = useState<Claim[]>(() => demo ? demoClaims(language) : [])
  const [showSettings, setShowSettings] = useState(false)
  const [severity, setSeverity] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const active = useRef<AbortController | null>(null)

  useEffect(() => {
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en'
  }, [language])
  useEffect(() => () => active.current?.abort(), [])

  function toggleLanguage() {
    const next = language === 'en' ? 'zh' : 'en'
    setLanguage(next)
    setNotice('')
    try { localStorage.setItem(languageKey, next) } catch { setNotice(languages[next].storageError) }
    if (demo && draft === samples[language]) {
      setDraft(samples[next])
      const sample = demoClaims(next)
      setClaims((current) => current.map((claim, index) => ({
        ...claim, text: sample[index].text, primary: claim.primary ? sample[index].primary : undefined,
      })))
    }
  }

  function persist(next: Settings, message: string) {
    setSettings(next)
    try { saveSettings(next); setNotice(message) } catch { setNotice(t.storageError) }
  }

  function loadSample() {
    setDraft(samples[language])
    setClaims(demo ? demoClaims(language) : splitClaims(samples[language]))
    setNotice('')
  }

  function split() {
    const result = splitClaims(draft)
    setClaims(result)
    setNotice(result.length ? t.splitDone : t.emptyDraft)
  }

  function changeStatus(id: number, status: Status) {
    setClaims((current) => current.map((claim) => claim.id === id ? { ...claim, status } : claim))
  }

  async function audit(id?: number) {
    if (active.current) return
    const existing = claims.length ? claims : splitClaims(draft)
    const targets = id === undefined ? existing : existing.filter((claim) => claim.id === id)
    if (!targets.length) { setNotice(t.emptyDraft); return }
    setClaims(existing)
    if (demo) {
      const source = sampleLanguage(draft)
      if (!source) { setNotice(t.demoCustom); return }
      const reviewed = demoClaims(source, language)
      setClaims(existing.map((claim) => id === undefined || claim.id === id ? {
        ...claim, primary: reviewed[claim.id - 1].primary, secondary: undefined, crossError: undefined,
      } : claim))
      setNotice(t.complete)
      return
    }

    const { primary, secondary, crossCheck } = settings
    try {
      if (!primary.model.trim() || (crossCheck && (!secondary.model.trim() || !secondary.key.trim()))) throw new Error('missingConfig')
      endpoint(primary)
      if (crossCheck && providerIdentity(primary) === providerIdentity(secondary)) throw new Error('duplicateProvider')
    } catch (error) { setNotice(t[errorKey(error)]); return }

    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setNotice(t.running)
    let crossFailed = false
    try {
      for (let start = 0; start < targets.length; start += 4) {
        const batch = targets.slice(start, start + 4)
        const result = await requestAudit(primary, batch, language, controller.signal)
        if (controller.signal.aborted) break
        setClaims((current) => current.map((claim) => result.has(claim.id) ? {
          ...claim, primary: result.get(claim.id), secondary: undefined, crossError: undefined,
        } : claim))
        if (crossCheck) {
          try {
            const other = await requestAudit(secondary, batch, language, controller.signal)
            if (controller.signal.aborted) break
            setClaims((current) => current.map((claim) => other.has(claim.id) ? { ...claim, secondary: other.get(claim.id) } : claim))
          } catch (error) {
            if (controller.signal.aborted) break
            crossFailed = true
            const message = t[errorKey(error)]
            setClaims((current) => current.map((claim) => result.has(claim.id) ? { ...claim, crossError: message } : claim))
          }
        }
      }
      setNotice(controller.signal.aborted ? t.cancelled : crossFailed ? `${t.complete} ${t.crossFailed}` : t.complete)
    } catch (error) { setNotice(t[errorKey(error)]) }
    finally { active.current = null; setBusy(false) }
  }

  async function exportReport(format: 'md' | 'json', copy: boolean) {
    const content = format === 'md' ? exportMarkdown(claims, t) : exportJson(claims)
    if (copy) {
      try { await navigator.clipboard.writeText(content); setNotice(t.copied) }
      catch { setNotice(t.copyError) }
      return
    }
    const url = URL.createObjectURL(new Blob([content], { type: format === 'md' ? 'text/markdown;charset=utf-8' : 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `claimaudit-report.${format}`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const visible = claims.filter((claim) => (severity === 'all' || claim.primary?.findings.some((finding) => finding.severity === severity) ||
    claim.secondary?.findings.some((finding) => finding.severity === severity)) && (statusFilter === 'all' || claim.status === statusFilter))
  const reviewed = claims.filter((claim) => claim.primary).length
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
        <button disabled={busy} onClick={() => setShowSettings(true)}>{t.settings}</button>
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
              onChange={(event) => { setDraft(event.target.value); setClaims([]); setNotice('') }} />
            <div className="row controls">
              <button disabled={busy} onClick={split}>{t.split}</button>
              <button className="primary" disabled={busy} onClick={() => void audit()}>{t.audit}</button>
              {busy && <button onClick={() => active.current?.abort()}>{t.cancel}</button>}
            </div>
            <p role="status" className="notice">{notice}</p>
          </section>
          <section className="panel">
            <h2>{t.export}</h2><p className="muted">{t.exportNote}</p>
            <div className="export-grid">
              <button disabled={!claims.length || busy} onClick={() => void exportReport('md', false)}>{t.downloadMd}</button>
              <button disabled={!claims.length || busy} onClick={() => void exportReport('md', true)}>{t.copyMd}</button>
              <button disabled={!claims.length || busy} onClick={() => void exportReport('json', false)}>{t.downloadJson}</button>
              <button disabled={!claims.length || busy} onClick={() => void exportReport('json', true)}>{t.copyJson}</button>
            </div>
          </section>
        </div>
        <section className="panel results" aria-labelledby="review-title">
          <h2 id="review-title">{t.review}</h2>
          <dl className="counts">
            <div><dt>{t.claims}</dt><dd>{claims.length}</dd></div>
            <div><dt>{t.reviewed}</dt><dd>{reviewed}</dd></div>
            <div><dt>{t.issues}</dt><dd>{issues}</dd></div>
          </dl>
          <div className="filters">
            <label>{t.severity}<select value={severity} onChange={(event) => setSeverity(event.target.value)}>
              <option value="all">{t.all}</option>{severities.map((value) => <option value={value} key={value}>{t[value]}</option>)}
            </select></label>
            <label>{t.status}<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="all">{t.all}</option>{statuses.map((value) => <option value={value} key={value}>{t[value]}</option>)}
            </select></label>
          </div>
          {!visible.length && <p className="empty muted">{claims.length ? t.noMatches : t.empty}</p>}
          <ol className="claim-list">
            {visible.map((claim) => {
              const level = highestSeverity({ summary: '', findings: [...(claim.primary?.findings ?? []), ...(claim.secondary?.findings ?? [])] })
              const match = comparison(claim.primary, claim.secondary)
              return <li key={claim.id} className="claim">
                <div className="row spread claim-meta">
                  <span>{t.claim} {claim.id}</span>
                  <div className="row">{level && <span className={`badge ${level}`}>{t[level]}</span>}<span className="chip">{t[claim.status]}</span></div>
                </div>
                <h3>{claim.text}</h3>
                {!claim.primary && <p className="muted">{t.unchecked}</p>}
                {claim.primary && <>{(claim.secondary || claim.crossError) && <h4>{t.primary}</h4>}<ReviewDetails review={claim.primary} t={t} /></>}
                {claim.secondary && <details className="second-review">
                  <summary>{t.secondary} · {match && t[match]}</summary>
                  <p className="muted">{t.comparisonNote}</p>
                  <ReviewDetails review={claim.secondary} t={t} />
                </details>}
                {claim.crossError && <p className="muted">{t.crossFailed} {claim.crossError}</p>}
                <div className="row claim-actions">
                  <button disabled={busy || claim.status === 'accepted'} onClick={() => changeStatus(claim.id, 'accepted')}>{t.accept}</button>
                  <button disabled={busy || claim.status === 'ignored'} onClick={() => changeStatus(claim.id, 'ignored')}>{t.ignore}</button>
                  {claim.status !== 'pending' && <button disabled={busy} onClick={() => changeStatus(claim.id, 'pending')}>{t.reset}</button>}
                  <button disabled={busy} onClick={() => void audit(claim.id)}>{t.recheck}</button>
                </div>
              </li>
            })}
          </ol>
        </section>
      </div>
    </main>
    <footer><p>{t.privacy}</p><p>{t.disclaimer}</p></footer>
    {showSettings && <SettingsDialog settings={settings} t={t} onClose={() => setShowSettings(false)}
      onSave={(next) => { persist(next, t.saved); setShowSettings(false) }}
      onForget={(slot) => persist({ ...settings, [slot]: { ...settings[slot], key: '', remember: false } }, t.forgotten)} />}
  </div>
}
