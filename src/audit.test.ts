import { describe, expect, it } from 'vitest'
import { comparison, extractJson, parseReviews, splitClaims, type Review } from './audit'
import { demoClaims } from './demo'
import { en, zh } from './i18n'
import { exportCsv, exportJson, exportMarkdown } from './report'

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
  expect(comparison(primary, secondary)).toBe('matchingCategories')
  expect(comparison(primary, { ...secondary, findings: [] })).toBe('differentCategories')
  expect(comparison(primary)).toBeUndefined()
})

it('exports findings, fixes and decisions in Markdown and JSON', () => {
  const first = demoClaims('en')[0]
  const claims = [{ ...first, text: '[draft](javascript:example)', status: 'accepted' as const, secondary: first.primary, secondaryRun: first.run, secondaryStage: 'done' as const }]
  expect(exportMarkdown(claims)).toContain('\\[draft\\]\\(javascript\\:example\\)')
  expect(exportMarkdown(claims)).toContain('**High · Fact**')
  expect(exportMarkdown(claims)).toContain('Suggested fix')
  expect(exportMarkdown(claims)).toContain('Matching issue categories')
  expect(exportMarkdown(claims, zh)).toContain('已接受')
  expect(JSON.parse(exportJson(claims))).toEqual({ version: 2, mode: 'demo', language: 'en', completion: 'complete', claims: [{ ...claims[0], comparison: 'matching_issue_categories' }] })
})

it('has identical keys in both locales', () => {
  expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
})


it('preserves initials, splits sentence-final acronyms and joins soft wraps', () => {
  const draft = 'A. Smith measured 3.14 cm. We visited the U.S. It rained.\rThis soft\r\nwrapped line continues.\n\nA. First item\nB. Second item\n- 列表内\n容；继续。'
  expect(splitClaims(draft).map(({ text }) => text)).toEqual([
    'A. Smith measured 3.14 cm.', 'We visited the U.S.', 'It rained.', 'This soft wrapped line continues.',
    'First item', 'Second item', '列表内容；', '继续。',
  ])
})

it('skips invalid envelopes, handles shuffled IDs, and rejects conflicting candidates', () => {
  const valid = { reviews: [{ id: 2, summary: 'Two', findings: [] }, { id: 1, summary: 'One', findings: [] }] }
  const payload = JSON.stringify(valid)
  const invalid = JSON.stringify({ reviews: [{ id: 1, summary: 'Missing the second review', findings: [] }] })
  expect(parseReviews(`{"reviews":[]} ${invalid} ${payload}`, [1, 2]).get(1)?.summary).toBe('One')
  expect(() => parseReviews(`${payload} ${payload.replace('One', 'Different')}`, [1, 2])).toThrow('parse')
  expect(() => parseReviews('{'.repeat(1000) + payload, [1, 2])).toThrow('parse')
})

it('normalizes newlines and escapes untrusted Markdown', () => {
  const claims = [{ ...demoClaims('zh')[0], text: '<img src=x>\ranother\r\nline',
    primary: { summary: '    <script>\rhello\n**heading**', findings: [] }, crossError: 'overloaded' as const }]
  const md = exportMarkdown(claims, zh, 'demo', 'zh')
  expect(md).toContain('> \\<img src\\=x\\> another line')
  expect(md).toContain('\n\\<script\\> hello \\*\\*heading\\*\\*\n')
  expect(md).toContain(zh.overloaded)
  expect(md).not.toContain('\r')
  expect(JSON.parse(exportJson(claims)).claims[0].text).toBe('<img src=x>\nanother\nline')
})

function parseCsvRecords(csv: string) {
  const records: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i]
    if (quoted) {
      if (ch === '"' && csv[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(cell); cell = '' }
    else if (ch === '\r' && csv[i + 1] === '\n') { row.push(cell); records.push(row); row = []; cell = ''; i++ }
    else cell += ch
  }
  row.push(cell)
  records.push(row)
  return records
}

it('exports findings, unchecked claims, errors, and formula-safe cells as RFC 4180 CSV', () => {
  const run = {
    id: 1, mode: 'live' as const, time: '2026-01-01T00:00:00.000Z', language: 'en' as const,
    primary: { provider: 'compatible' as const, model: 'model-a' },
    secondary: { provider: 'gemini' as const, model: 'model-b' },
  }
  const claims = [
    {
      id: 1, text: '=SUM(A1)\r\n"quoted", item', status: 'accepted' as const, run, primaryRun: run, secondaryRun: run,
      primaryStage: 'done' as const, secondaryStage: 'failed' as const, crossError: 'rateLimit' as const,
      primary: {
        summary: '+check',
        findings: [
          { severity: 'high' as const, type: 'fact' as const, issue: 'Issue 1, detail', fix: 'Fix 1' },
          { severity: 'low' as const, type: 'citation' as const, issue: '@handle', fix: ' -trim' },
        ],
      },
    },
    { id: 2, text: 'Unchecked claim', status: 'pending' as const },
  ]
  const csv = exportCsv(claims)
  const records = csv.split('\r\n')
  expect(records).toHaveLength(5)
  for (const record of records) {
    expect(record.replace(/"(?:[^"]|"")*"/g, '')).not.toContain('\n')
    expect(record.replace(/"(?:[^"]|"")*"/g, '')).not.toContain('\r')
  }
  expect(records[0]).toBe('Claim ID,Claim,Status,Reviewer,Provider,Model name,Review status,Summary,Severity,Issue type,Issue,Suggested fix,Comparison,Error')
  expect(records[1]).toContain('"\'=SUM(A1)\n""quoted"", item"')
  expect(records[1]).toContain("'+check,High,Fact,\"Issue 1, detail\",Fix 1")
  expect(records[2]).toContain("'+check,Low,Citation,'@handle,' -trim")
  expect(records[3]).toBe('1,"\'=SUM(A1)\n""quoted"", item",Accepted,Second model,Gemini,model-b,Review missing · Failed,,,,,,,The provider rate limit was reached. Wait before retrying.')
  expect(records[4]).toBe('2,Unchecked claim,Pending,,,,Awaiting audit,,,,,,,')
  const parsed = parseCsvRecords(csv)
  expect(parsed).toHaveLength(5)
  expect(parsed[1][1]).toBe('\'=SUM(A1)\n"quoted", item')
  const compared = exportCsv([{
    id: 1, text: 'Clear claim', status: 'ignored' as const, run, primaryRun: run, secondaryRun: run,
    primaryStage: 'done' as const, secondaryStage: 'done' as const,
    primary: { summary: 'No issues', findings: [] },
    secondary: { summary: 'Also clear', findings: [] },
  }])
  expect(compared).toContain('1,Clear claim,Ignored,Primary model,OpenAI-compatible,model-a,Current review · Completed,No issues,,,,,Matching issue categories,\r\n')
  expect(compared).toContain('1,Clear claim,Ignored,Second model,Gemini,model-b,Current review · Completed,Also clear,,,,,Matching issue categories,')
  const zhCsv = exportCsv(demoClaims('zh'), zh)
  expect(zhCsv.split('\r\n')[0]).toContain('论断编号,论断,状态,审查模型')
  expect(zhCsv).toContain('演示模式')
})

it('neutralizes leading LF, pre-normalization CR/tab, and full-width formula prefixes while preserving quoted multiline fields', () => {
  const run = {
    id: 1, mode: 'live' as const, time: '2026-01-01T00:00:00.000Z', language: 'en' as const,
    primary: { provider: 'compatible' as const, model: 'model-a' },
  }
  const cases = [
    { input: '\nleading lf', expected: "'\nleading lf" },
    { input: '\n=1+1', expected: "'\n=1+1" },
    { input: '\rleading cr', expected: "'\nleading cr" },
    { input: '\r\n=1+1', expected: "'\n=1+1" },
    { input: '\tleading tab', expected: "'\tleading tab" },
    { input: ' \r\n=spaced crlf', expected: "' \n=spaced crlf" },
    { input: '＝SUM(A1)', expected: "'＝SUM(A1)" },
    { input: '＋1', expected: "'＋1" },
    { input: '－1', expected: "'－1" },
    { input: '＠user', expected: "'＠user" },
    { input: ' ＝spaced', expected: "' ＝spaced" },
    { input: ' \n＋spaced lf', expected: "' \n＋spaced lf" },
    { input: 'Line 1\nLine 2', expected: 'Line 1\nLine 2' },
    { input: 'Line 1\r\n=Line 2', expected: 'Line 1\n=Line 2' },
  ]
  const claims = cases.map(({ input }, index) => ({
    id: index + 1, text: input, status: 'pending' as const, run, primaryRun: run, primaryStage: 'done' as const,
    primary: { summary: 'Line A\nLine B', findings: [] },
  }))
  const csv = exportCsv(claims)
  const records = csv.split('\r\n')
  expect(records).toHaveLength(cases.length + 1)
  const parsed = parseCsvRecords(csv)
  expect(parsed).toHaveLength(cases.length + 1)
  cases.forEach(({ expected }, index) => {
    expect(parsed[index + 1][1]).toBe(expected)
    expect(parsed[index + 1][7]).toBe('Line A\nLine B')
  })
})

it('separates retained review and failed attempt provenance across models in both locales', () => {
  const run1 = {
    id: 1, mode: 'live' as const, time: '2026-01-01T00:00:00.000Z', language: 'en' as const,
    primary: { provider: 'compatible' as const, model: 'model-old' },
    secondary: { provider: 'gemini' as const, model: 'cross-old' },
  }
  const run2 = {
    id: 2, mode: 'live' as const, time: '2026-01-02T00:00:00.000Z', language: 'en' as const,
    primary: { provider: 'gemini' as const, model: 'model-new' },
    secondary: { provider: 'anthropic' as const, model: 'cross-new' },
  }
  const claims = [
    {
      id: 1, text: 'Claim 1', status: 'accepted' as const,
      run: run2, primaryRun: run1, primaryStage: 'failed' as const, error: 'overloaded' as const,
      primary: {
        summary: 'Old summary',
        findings: [
          { severity: 'high' as const, type: 'fact' as const, issue: 'Old issue 1', fix: 'Fix 1' },
          { severity: 'low' as const, type: 'logic' as const, issue: 'Old issue 2', fix: 'Fix 2' },
        ],
      },
    },
    {
      id: 2, text: 'Claim 2', status: 'pending' as const,
      run: run2, primaryRun: run2, secondaryRun: run1,
      primaryStage: 'done' as const, secondaryStage: 'failed' as const, crossError: 'rateLimit' as const,
      primary: { summary: 'Current primary', findings: [] },
      secondary: { summary: 'Old cross-check', findings: [{ severity: 'medium' as const, type: 'number' as const, issue: 'Old num', fix: 'Fix num' }] },
    },
    {
      id: 3, text: 'Claim 3', status: 'pending' as const,
      run: run2, primaryRun: run1, primaryStage: 'cancelled' as const,
      primary: { summary: 'Cancelled rerun', findings: [] },
    },
  ]
  const enRows = parseCsvRecords(exportCsv(claims))
  expect(enRows).toHaveLength(9)
  expect(enRows[1]).toEqual(['1', 'Claim 1', 'Accepted', 'Primary model', 'OpenAI-compatible', 'model-old', 'Previous review · Completed', 'Old summary', 'High', 'Fact', 'Old issue 1', 'Fix 1', '', ''])
  expect(enRows[2]).toEqual(['1', 'Claim 1', 'Accepted', 'Primary model', 'OpenAI-compatible', 'model-old', 'Previous review · Completed', 'Old summary', 'Low', 'Logic', 'Old issue 2', 'Fix 2', '', ''])
  expect(enRows[3]).toEqual(['1', 'Claim 1', 'Accepted', 'Primary model', 'Gemini', 'model-new', 'Latest attempt · Failed', '', '', '', '', '', '', en.overloaded])
  expect(enRows[4]).toEqual(['2', 'Claim 2', 'Pending', 'Primary model', 'Gemini', 'model-new', 'Current review · Completed', 'Current primary', '', '', '', '', '', ''])
  expect(enRows[5]).toEqual(['2', 'Claim 2', 'Pending', 'Second model', 'Gemini', 'cross-old', 'Previous review · Completed', 'Old cross-check', 'Medium', 'Number', 'Old num', 'Fix num', '', ''])
  expect(enRows[6]).toEqual(['2', 'Claim 2', 'Pending', 'Second model', 'Anthropic', 'cross-new', 'Latest attempt · Failed', '', '', '', '', '', '', en.rateLimit])
  expect(enRows[7]).toEqual(['3', 'Claim 3', 'Pending', 'Primary model', 'OpenAI-compatible', 'model-old', 'Previous review · Completed', 'Cancelled rerun', '', '', '', '', '', ''])
  expect(enRows[8]).toEqual(['3', 'Claim 3', 'Pending', 'Primary model', 'Gemini', 'model-new', 'Latest attempt · Cancelled', '', '', '', '', '', '', ''])

  const zhRows = parseCsvRecords(exportCsv([claims[0]], zh))
  expect(zhRows).toHaveLength(4)
  expect(zhRows[1][4]).toBe(zh.compatible)
  expect(zhRows[1][5]).toBe('model-old')
  expect(zhRows[1][6]).toBe('先前结果 · 已完成')
  expect(zhRows[1][13]).toBe('')
  expect(zhRows[3][4]).toBe('Gemini')
  expect(zhRows[3][5]).toBe('model-new')
  expect(zhRows[3][6]).toBe('本次尝试 · 已失败')
  expect(zhRows[3][13]).toBe(zh.overloaded)
})
