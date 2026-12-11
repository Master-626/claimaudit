import type { MessageKey } from './i18n'
import type { Language, Provider } from './settings'

export const severities = ['high', 'medium', 'low'] as const
export const issueTypes = ['fact', 'number', 'logic', 'citation'] as const
export const statuses = ['pending', 'accepted', 'ignored'] as const
export type Severity = typeof severities[number]
export type IssueType = typeof issueTypes[number]
export type Status = typeof statuses[number]
export type Finding = { severity: Severity; type: IssueType; issue: string; fix: string }
export type Review = { findings: Finding[]; summary: string }
export type RunProvider = { provider: Provider; model: string }
export type Run = {
  id: number; mode: 'demo' | 'live'; time: string; language: Language
  primary?: RunProvider; secondary?: RunProvider; secondaryUnavailable?: boolean
}
export type Stage = 'waiting' | 'done' | 'failed' | 'cancelled' | 'skipped'
export type Claim = { id: number; text: string; status: Status; primary?: Review; secondary?: Review; crossError?: MessageKey; error?: MessageKey; run?: Run; primaryRun?: Run; secondaryRun?: Run; primaryStage?: Stage; secondaryStage?: Stage }

// Title abbreviations and single initials normally continue the same sentence.
const abbreviations = /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|Fig|No|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.|\b(?:[A-Za-z]\.){2,}|\b[A-Z]\.)$/i
const closers = /["'”’」』）)】\]]/

export function splitClaims(draft: string): Claim[] {
  const chunks: string[] = []
  const lines = draft.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim())
  const listPrefix = /^(?:[-*+•]\s+|[①-⑳]\s*|\d+[.)]\s+|(?:\d+|[一二三四五六七八九十]+)[、）]\s*|[（(]\d+[）)]\s*|[A-Za-z]\)\s+)/
  const paragraphs: string[] = []
  let paragraph = ''
  for (const [index, raw] of lines.entries()) {
    const alpha = /^([A-Za-z])\.\s+/.exec(raw)
    const adjacent = [lines[index - 1], lines[index + 1]].some((line, side) => {
      const marker = /^([A-Za-z])\.\s+/.exec(line ?? '')
      return alpha && marker && marker[1].charCodeAt(0) - alpha[1].charCodeAt(0) === (side ? 1 : -1)
    })
    const prefix = adjacent ? /^[A-Za-z]\.\s+/ : listPrefix
    if (!raw || prefix.test(raw)) {
      if (paragraph) paragraphs.push(paragraph)
      paragraph = ''
    }
    const line = raw.replace(prefix, '')
    if (line) {
      const cjkWrap = /\p{Script=Han}$/u.test(paragraph) && /^\p{Script=Han}/u.test(line)
      paragraph += (paragraph && !cjkWrap ? ' ' : '') + line
    }
  }
  if (paragraph) paragraphs.push(paragraph)
  for (const line of paragraphs) {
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
        const before = line.slice(start, i + 1)
        const after = line.slice(i + 1)
        const canEndSentence = /\b(?:[A-Z]\.){2,}$|\betc\.$/i.test(before)
        if (next && abbreviations.test(before) &&
          !(canEndSentence && /^\s+(?:[A-Z][a-z]+|[“"])/.test(after))) continue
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

export function extractJson(
  input: string,
  matches: (value: unknown) => boolean = () => true,
  signatureOf: (value: unknown) => string = JSON.stringify,
): unknown {
  if (input.length > 128_000) throw new Error('parse')
  try {
    const value: unknown = JSON.parse(input.trim())
    if (matches(value)) return value
  } catch { /* Search for JSON embedded in prose or code fences. */ }
  let remaining = 256_000
  let candidate: unknown
  let signature: string | undefined
  for (let start = 0; start < input.length; start++) {
    if (!'{['.includes(input[start])) continue
    const stack: string[] = []
    let quoted = false
    let escaped = false
    for (let end = start; end < input.length; end++) {
      if (--remaining < 0) throw new Error('parse')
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
          let value: unknown
          try { value = JSON.parse(input.slice(start, end + 1)) }
          catch { break }
          if (matches(value)) {
            const serialized = signatureOf(value)
            if (signature !== undefined && signature !== serialized) throw new Error('parse')
            candidate = value
            signature = serialized
          }
          start = end
          break
        }
      }
    }
  }
  if (signature !== undefined) return candidate
  throw new Error('parse')
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseReviews(input: string, ids: number[]): Map<number, Review> {
  let result = new Map<number, Review>()
  extractJson(input, (value) => {
    try { result = validateReviews(value, ids); return true }
    catch { return false }
  }, () => JSON.stringify(ids.map((id) => result.get(id))))
  return result
}

function validateReviews(data: unknown, ids: number[]): Map<number, Review> {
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
  return signature(primary) === signature(secondary) ? 'matchingCategories' : 'differentCategories'
}


export function currentComparison(claim: Claim) {
  if (claim.run && (claim.primaryStage !== 'done' || claim.secondaryStage !== 'done' ||
    claim.primaryRun?.id !== claim.run.id || claim.secondaryRun?.id !== claim.run.id)) return undefined
  return comparison(claim.primary, claim.secondary)
}

export function reviewState(review: Review | undefined, stage: Stage | undefined) {
  return stage === 'done' ? 'currentResult' : review && stage ? 'staleResult' : 'missingResult'
}

export function completion(claims: Claim[]) {
  const done = claims.filter((claim) => claim.primary && (!claim.run ||
    (claim.primaryStage === 'done' && (!claim.secondaryStage || claim.secondaryStage === 'done'))))
  if (!claims.some((claim) => claim.run || claim.primary)) return 'unchecked'
  if (done.length !== claims.length) return 'partial'
  return new Set(done.map((claim) => claim.run?.id)).size <= 1 ? 'complete' : 'mixed'
}
