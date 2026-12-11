export const severities = ['high', 'medium', 'low'] as const
export const issueTypes = ['fact', 'number', 'logic', 'citation'] as const
export const statuses = ['pending', 'accepted', 'ignored'] as const
export type Severity = typeof severities[number]
export type IssueType = typeof issueTypes[number]
export type Status = typeof statuses[number]
export type Finding = { severity: Severity; type: IssueType; issue: string; fix: string }
export type Review = { findings: Finding[]; summary: string }
export type Claim = { id: number; text: string; status: Status; primary?: Review; secondary?: Review; crossError?: string }

const abbreviations = /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|Fig|No|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.|\b(?:[A-Za-z]\.){2,}|\b[A-Z]\.)$/i
const closers = /["'”’」』）)】\]]/

export function splitClaims(draft: string): Claim[] {
  const chunks: string[] = []
  for (const raw of draft.split(/\r?\n/)) {
    const line = raw.trim().replace(/^(?:(?:[-*+•]\s+|[①-⑳]\s*|(?:\d+|[A-Za-z])[.)]\s+|(?:\d+|[一二三四五六七八九十]+)[、）]\s*|[（(]\d+[）)]\s*))/, '')
    if (!line) continue
    // Preserve punctuation inside URLs while allowing punctuation after a URL to end a sentence.
    const urls = [...line.matchAll(/(?:\b(?:https?:\/\/|www\.))[^\s<>"'，。！？；、（）【】]+/gi)]
      .map((match) => [match.index, match.index + match[0].replace(/[.!?;,)\]]+$/, '').length])
    let start = 0
    for (let i = 0; i < line.length; i++) {
      const char = line[i]
      if (!/[.!?;。！？；]/.test(char) || urls.some(([from, to]) => i >= from && i < to)) continue
      const next = line[i + 1] ?? ''
      if (char === '.') {
        if (/\d/.test(line[i - 1] ?? '') && /\d/.test(next)) continue
        if (/[a-z0-9]/i.test(next) && /[a-z0-9]/i.test(line[i - 1] ?? '')) continue
        if (next && abbreviations.test(line.slice(start, i + 1))) continue
      }
      while (i + 1 < line.length && (/[.!?;。！？；]/.test(line[i + 1]) || closers.test(line[i + 1]))) i++
      chunks.push(line.slice(start, i + 1).trim())
      start = i + 1
    }
    const rest = line.slice(start).trim()
    if (rest) chunks.push(rest)
  }
  return chunks.map((text, index) => ({ id: index + 1, text, status: 'pending' }))
}

export function extractJson(input: string, matches: (value: unknown) => boolean = () => true): unknown {
  try {
    const value: unknown = JSON.parse(input.trim())
    if (matches(value)) return value
  } catch { /* Search for JSON embedded in prose or code fences. */ }
  for (let start = 0; start < input.length; start++) {
    if (!'{['.includes(input[start])) continue
    const stack: string[] = []
    let quoted = false
    let escaped = false
    for (let end = start; end < input.length; end++) {
      const char = input[end]
      if (quoted) {
        if (escaped) escaped = false
        else if (char === '\\') escaped = true
        else if (char === '"') quoted = false
      } else if (char === '"') quoted = true
      else if (char === '{' || char === '[') stack.push(char)
      else if (char === '}' || char === ']') {
        if (stack.pop() !== (char === '}' ? '{' : '[')) break
        if (!stack.length) {
          try {
            const value: unknown = JSON.parse(input.slice(start, end + 1))
            if (matches(value)) return value
          } catch { /* Continue looking for another candidate. */ }
          break
        }
      }
    }
  }
  throw new Error('parse')
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseReviews(input: string, ids: number[]): Map<number, Review> {
  const data = extractJson(input, (value) => record(value) && Array.isArray(value.reviews))
  if (!record(data) || !Array.isArray(data.reviews)) throw new Error('parse')
  const reviews = new Map<number, Review>()
  for (const item of data.reviews as unknown[]) {
    if (!record(item) || typeof item.id !== 'number' || !ids.includes(item.id) || reviews.has(item.id) ||
      typeof item.summary !== 'string' || !item.summary.trim() || !Array.isArray(item.findings)) throw new Error('parse')
    const findings = (item.findings as unknown[]).map((finding): Finding => {
      if (!record(finding) || !severities.includes(finding.severity as Severity) ||
        !issueTypes.includes(finding.type as IssueType) || typeof finding.issue !== 'string' ||
        !finding.issue.trim() || typeof finding.fix !== 'string' || !finding.fix.trim()) throw new Error('parse')
      return { severity: finding.severity as Severity, type: finding.type as IssueType, issue: finding.issue, fix: finding.fix }
    })
    reviews.set(item.id, { summary: item.summary, findings })
  }
  if (reviews.size !== ids.length) throw new Error('parse')
  return reviews
}

export function highestSeverity(review?: Review): Severity | undefined {
  return severities.find((severity) => review?.findings.some((finding) => finding.severity === severity))
}

export function comparison(primary?: Review, secondary?: Review) {
  if (!primary || !secondary) return undefined
  const signature = (review: Review) => [...new Set(review.findings.map(({ type, severity }) => `${type}:${severity}`))].sort().join(',')
  return signature(primary) === signature(secondary) ? 'agreement' : 'disagreement'
}
