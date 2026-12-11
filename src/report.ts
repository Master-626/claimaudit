import { completion, currentComparison, reviewState, type Claim, type Review, type Run } from './audit'
import { en, type Messages } from './i18n'
import type { Language } from './settings'

const defaultMode = (claims: Claim[]) => claims.find((claim) => claim.run)?.run?.mode ?? 'live'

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
      provider ? [(provider.provider === 'compatible' ? t.compatible : provider.provider === 'gemini' ? 'Gemini' : 'Anthropic') + ' / ' + escape(provider.model)] : [])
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
            ...(stage ? [`${t[reviewState(review, stage)]} · ${t[stage === 'cancelled' ? 'cancelledStage' : stage]}`, ''] : []),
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
