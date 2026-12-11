import { completion, currentComparison, reviewState, type Claim, type Review, type Run, type RunProvider, type Stage } from './audit'
import { en, type Messages } from './i18n'
import type { Language } from './settings'

const defaultMode = (claims: Claim[]) => claims.find((claim) => claim.run)?.run?.mode ?? 'live'
const providerName = (provider: RunProvider, t: Messages) =>
  provider.provider === 'compatible' ? t.compatible : provider.provider === 'gemini' ? 'Gemini' : 'Anthropic'
const stageLabelKey = (stage: Stage) => stage === 'cancelled' ? 'cancelledStage' : stage
const stageText = (review: Review | undefined, stage: Stage, t: Messages) =>
  `${t[reviewState(review, stage)]} · ${t[stageLabelKey(stage)]}`

export function exportJson(claims: Claim[], mode = defaultMode(claims), language: Language = 'en') {
  return JSON.stringify({
    version: 2,
    mode,
    language,
    completion: completion(claims),
    claims: claims.map((claim) => ({
      ...claim,
      comparison: ({ matchingCategories: 'matching_issue_categories', differentCategories: 'different_issue_categories', none: null } as const)[currentComparison(claim) ?? 'none'] ?? null,
    })),
  }, (_key, value: unknown) => typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : value, 2)
}

const escape = (value: string) => value.replace(/\r\n?|\n/g, ' ').trim().replace(/[\\`*_{}[\]()<>#+.!|=&~:-]/g, '\\$&')

export function exportMarkdown(claims: Claim[], t: Messages = en, mode = defaultMode(claims), language: Language = 'en') {
  const runLine = (run: Run, slot?: 'primary' | 'secondary') => {
    const models = (slot ? [run[slot]] : [run.primary, run.secondary]).flatMap((provider) =>
      provider ? [providerName(provider, t) + ' / ' + escape(provider.model)] : [])
    return [t[run.mode], t.runTime + ' ' + escape(run.time), t.reviewLanguage + ' ' + run.language, ...models].join(' · ')
  }
  const reviewLines = (review: Review) => [
    escape(review.summary),
    ...review.findings.flatMap((finding) => [
      `- **${t[finding.severity]} · ${t[finding.type]}** — ${escape(finding.issue)}`,
      `  - **${t.fix}** — ${escape(finding.fix)}`,
    ]),
  ]
  return [
    `# ${t.report}`,
    '',
    `**${t[mode]}** · ${t[completion(claims)]} · ${t.reportLanguage} ${language}`,
    ...claims.flatMap((claim) => {
      const match = currentComparison(claim)
      return [
        '', `## ${t.claim} ${claim.id}`, '', `> ${escape(claim.text)}`, '', `**${t.status}** · ${t[claim.status]}`,
        ...(claim.run ? ['', runLine(claim.run)] : []),
        ...(claim.run?.secondaryUnavailable ? ['', t.secondaryUnavailable] : []),
        ...(['primary', 'secondary'] as const).flatMap((slot) => {
          const review = claim[slot]
          const stage = slot === 'primary' ? claim.primaryStage : claim.secondaryStage
          const run = slot === 'primary' ? claim.primaryRun : claim.secondaryRun
          if (!review && !stage) return slot === 'primary' ? ['', t.unchecked] : []
          return [
            '', `### ${t[slot]}`, '',
            ...(stage ? [stageText(review, stage, t), ''] : []),
            ...(run && run.id !== claim.run?.id ? [runLine(run, slot), ''] : []),
            ...(review ? reviewLines(review) : []),
          ]
        }),
        ...(claim.error ? ['', t[claim.error]] : []),
        ...(match ? ['', `**${t[match]}** — ${t.comparisonNote}`] : []),
        ...(claim.crossError ? ['', `${t.crossFailed} ${t[claim.crossError]}`] : []),
      ]
    }),
    '',
  ].join('\n')
}

function csvCell(value: string) {
  const safe = /^[\t\r\n ]*[=+\-@＝＋－＠]|^[\t\r\n]/.test(value) ? `'${value}` : value
  const normalized = safe.replace(/\r\n?/g, '\n')
  return /[",\n]/.test(normalized) ? `"${normalized.replace(/"/g, '""')}"` : normalized
}

/** Export claims, reviews, findings, and user decisions as RFC 4180 CSV. */
export function exportCsv(claims: Claim[], t: Messages = en) {
  const header = [t.claimId, t.claim, t.status, t.reviewer, t.provider, t.model, t.reviewStatus, t.summary, t.severity, t.issueType, t.issue, t.fix, t.comparison, t.error]
  const rows = claims.flatMap((claim) => {
    const match = currentComparison(claim)
    const comparisonText = match ? t[match] : ''
    const base = [String(claim.id), claim.text, t[claim.status]]
    const runMeta = (run: Run | undefined, slot: 'primary' | 'secondary'): [string, string] => {
      const slotProvider = run?.[slot]
      return [slotProvider ? providerName(slotProvider, t) : run ? t[run.mode] : '', slotProvider?.model ?? '']
    }
    const row = (reviewer: string, provider: string, model: string, reviewStatus: string, summary = '',
      severity = '', issueType = '', issue = '', fix = '', error = '') =>
      [...base, reviewer, provider, model, reviewStatus, summary, severity, issueType, issue, fix, comparisonText, error]
    const slotRows = (['primary', 'secondary'] as const).flatMap((slot) => {
      const review = claim[slot]
      const stage = slot === 'primary' ? claim.primaryStage : claim.secondaryStage
      const reviewRun = slot === 'primary' ? claim.primaryRun : claim.secondaryRun
      const attemptRun = claim.run
      const errorKey = slot === 'primary' ? claim.error : claim.crossError
      if (!review && !stage && !errorKey) return []
      const attemptStage: Stage | undefined = stage && stage !== 'done' ? stage : errorKey ? 'failed' : undefined
      const separateAttempt = Boolean(review && attemptStage)
      const [reviewProvider, reviewModel] = runMeta(separateAttempt ? reviewRun : reviewRun ?? attemptRun, slot)
      const reviewStatus = separateAttempt ? `${t.staleResult} · ${t.done}` : stage ? stageText(review, stage, t) : ''
      const retainedError = !separateAttempt && errorKey ? t[errorKey] : ''
      const retainedRows = !review?.findings.length
        ? [row(t[slot], reviewProvider, reviewModel, reviewStatus, review?.summary ?? '', '', '', '', '', retainedError)]
        : review.findings.map((finding) =>
            row(t[slot], reviewProvider, reviewModel, reviewStatus, review.summary, t[finding.severity], t[finding.type], finding.issue, finding.fix, retainedError))
      if (!separateAttempt || !attemptStage) return retainedRows
      const [attemptProvider, attemptModel] = runMeta(attemptRun, slot)
      const attemptStatus = `${t.latestAttempt} · ${t[stageLabelKey(attemptStage)]}`
      return [...retainedRows, row(t[slot], attemptProvider, attemptModel, attemptStatus, '', '', '', '', '', errorKey ? t[errorKey] : '')]
    })
    if (slotRows.length) return slotRows
    return [row('', '', '', t.unchecked)]
  })
  return [header, ...rows].map((record) => record.map(csvCell).join(',')).join('\r\n')
}
