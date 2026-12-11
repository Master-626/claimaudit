import { describe, expect, it } from 'vitest'
import { comparison, extractJson, parseReviews, splitClaims, type Review } from './audit'
import { demoClaims } from './demo'
import { en, zh } from './i18n'
import { exportJson, exportMarkdown } from './report'

describe('claim splitter', () => {
  it('handles English sentences, bullets, abbreviations, decimals and URLs', () => {
    expect(splitClaims('1. Dr. Mei measured 3.14 cm. It grew!\n- See https://example.test/v1.2?q=yes&n=3. Then compare.\n• The U.S. figure differs.').map(({ text }) => text)).toEqual([
      'Dr. Mei measured 3.14 cm.', 'It grew!', 'See https://example.test/v1.2?q=yes&n=3.', 'Then compare.', 'The U.S. figure differs.',
    ])
  })
  it('handles Chinese lists, punctuation, quotes and mixed text', () => {
    expect(splitClaims('一、气压不同；沸点也不同。\r\n（2）平均值为 3.5。她问：“是真的吗？”请核实！').map(({ text }) => text)).toEqual([
      '气压不同；', '沸点也不同。', '平均值为 3.5。', '她问：“是真的吗？”', '请核实！',
    ])
  })
  it('skips blank lines and preserves terminal punctuation', () => {
    expect(splitClaims(' \n\t')).toEqual([])
    expect(splitClaims('Wait... Really?!\nLast line')).toEqual([
      { id: 1, text: 'Wait...', status: 'pending' },
      { id: 2, text: 'Really?!', status: 'pending' },
      { id: 3, text: 'Last line', status: 'pending' },
    ])
  })
})

describe('model response', () => {
  it('reads plain JSON, fences and prose with balanced strings', () => {
    expect(extractJson('[1,2]')).toEqual([1, 2])
    expect(extractJson('Notes {invalid}\n```json\n{"text":"a } and [ with \\"quote\\""}\n```\nDone.')).toEqual({ text: 'a } and [ with "quote"' })
  })
  it('checks IDs, completeness and finding shape', () => {
    const valid = { id: 7, summary: 'Review', findings: [] }
    expect(parseReviews(JSON.stringify({ reviews: [valid] }), [7]).get(7)).toEqual({ summary: 'Review', findings: [] })
    expect(parseReviews('Input IDs [7]. Output: ' + JSON.stringify({ reviews: [valid] }), [7]).has(7)).toBe(true)
    for (const reviews of [[], [valid, valid], [{ ...valid, id: 8 }], [{ ...valid, findings: [{ severity: 'urgent' }] }]]) {
      expect(() => parseReviews(JSON.stringify({ reviews }), [7])).toThrow('parse')
    }
    expect(() => extractJson('no JSON')).toThrow('parse')
  })
})

it('compares reviews independently of wording and order', () => {
  const primary = demoClaims('en')[0].primary
  const secondary: Review = { summary: 'Different wording', findings: [{ ...primary.findings[0], fix: 'Check conditions' }] }
  expect(comparison(primary, secondary)).toBe('agreement')
  expect(comparison(primary, { ...secondary, findings: [] })).toBe('disagreement')
  expect(comparison(primary)).toBeUndefined()
})

it('exports findings, fixes and decisions in Markdown and JSON', () => {
  const first = demoClaims('en')[0]
  const claims = [{ ...first, text: '[draft](javascript:example)', status: 'accepted' as const, secondary: first.primary }]
  expect(exportMarkdown(claims)).toContain('\\[draft\\]\\(javascript:example\\)')
  expect(exportMarkdown(claims)).toContain('**High · Fact**')
  expect(exportMarkdown(claims)).toContain('Suggested fix')
  expect(exportMarkdown(claims)).toContain('Agreement')
  expect(exportMarkdown(claims, zh)).toContain('已接受')
  expect(JSON.parse(exportJson(claims))).toEqual({ version: 1, claims: [{ ...claims[0], comparison: 'agreement' }] })
})

it('has identical keys in both locales', () => {
  expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
})
