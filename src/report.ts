import { comparison, type Claim, type Review } from './audit'
import { en, type Messages } from './i18n'

export function exportJson(claims: Claim[]) {
  return JSON.stringify({
    version: 1,
    claims: claims.map((claim) => ({ ...claim, comparison: comparison(claim.primary, claim.secondary) ?? null })),
  }, null, 2)
}

const escape = (value: string) => value.replace(/[\\`*_{}[\]()<>#+.!|=-]/g, '\\$&').replace(/\r?\n/g, ' ')

export function exportMarkdown(claims: Claim[], t: Messages = en) {
  const reviewLines = (review: Review) => [
    escape(review.summary),
    ...review.findings.flatMap((finding) => [
      `- **${t[finding.severity]} · ${t[finding.type]}** — ${escape(finding.issue)}`,
      `  - **${t.fix}** — ${escape(finding.fix)}`,
    ]),
  ]
  return [
    `# ${t.report}`,
    ...claims.flatMap((claim) => {
      const match = comparison(claim.primary, claim.secondary)
      return [
        '', `## ${t.claim} ${claim.id}`, '', `> ${escape(claim.text)}`, '', `**${t.status}** · ${t[claim.status]}`,
        '', ...(claim.primary ? [`### ${t.primary}`, '', ...reviewLines(claim.primary)] : [t.unchecked]),
        ...(claim.secondary ? ['', `### ${t.secondary}`, '', ...reviewLines(claim.secondary)] : []),
        ...(match ? ['', `**${t[match]}** — ${t.comparisonNote}`] : []),
        ...(claim.crossError ? ['', `${t.crossFailed} ${escape(claim.crossError)}`] : []),
      ]
    }),
    '',
  ].join('\n')
}
