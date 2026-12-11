import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import { samples } from './demo'
import { defaultSettings, languageKey, loadSettings, saveSettings, settingsKey } from './settings'

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('persists only remembered keys and handles forget and corrupt storage', () => {
  const settings = defaultSettings()
  settings.primary.key = 'session-key'
  settings.secondary.key = 'remembered-key'
  settings.secondary.remember = true
  settings.crossCheck = true
  saveSettings(settings)
  expect(localStorage.getItem(settingsKey)).not.toContain('session-key')
  expect(loadSettings().primary.key).toBe('')
  expect(loadSettings().secondary.key).toBe('remembered-key')
  expect(loadSettings().crossCheck).toBe(true)
  settings.secondary.remember = false
  saveSettings(settings)
  expect(localStorage.getItem(settingsKey)).not.toContain('remembered-key')
  localStorage.setItem(settingsKey, 'invalid JSON')
  expect(loadSettings()).toEqual(defaultSettings())
})

it('starts with an audited sample and supports review actions without any network', () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  expect(screen.getByText('Demo mode')).toBeDefined()
  expect((screen.getByLabelText('Draft') as HTMLTextAreaElement).value).toBe(samples.en)
  expect(screen.getAllByText('Suggested fix')).toHaveLength(4)
  const first = screen.getAllByRole('listitem')[0]
  fireEvent.click(within(first).getByRole('button', { name: 'Accept · Claim 1' }))
  expect(within(first).getByText('Accepted')).toBeDefined()
  fireEvent.click(within(first).getByRole('button', { name: 'Re-check · Claim 1' }))
  expect(within(first).getByText('Accepted')).toBeDefined()
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'accepted' } })
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: '中文' }))
  expect(screen.getByText('演示模式')).toBeDefined()
  expect(localStorage.getItem(languageKey)).toBe('zh')
  expect(fetchMock).not.toHaveBeenCalled()
})

it('can audit a draft with independent providers and labels differing issue categories', async () => {
  const settings = defaultSettings()
  settings.primary = { ...settings.primary, baseUrl: 'https://example.test/v1', model: 'one', key: 'first', remember: true }
  settings.secondary = { ...settings.secondary, model: 'two', key: 'second', remember: true }
  settings.crossCheck = true
  saveSettings(settings)
  const primary = JSON.stringify({ reviews: [{ id: 1, summary: 'Primary response', findings: [] }] })
  const secondary = JSON.stringify({ reviews: [{ id: 1, summary: 'Second response', findings: [
    { severity: 'low', type: 'citation', issue: 'Missing source', fix: 'Cite a source' },
  ] }] })
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: primary } }] })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: secondary }] } }] })))
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'A claim.' } })
  fireEvent.click(screen.getByRole('button', { name: 'Audit' }))
  expect(await screen.findByText('Different issue categories')).toBeDefined()
  expect(screen.getByText('Primary response')).toBeDefined()
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

function rememberedSettings(crossCheck = false) {
  const settings = defaultSettings()
  settings.primary = { ...settings.primary, baseUrl: 'https://example.test/v1', model: 'audit-model', key: 'primary-sentinel', remember: true }
  settings.secondary = { ...settings.secondary, model: 'cross-model', key: 'secondary-sentinel', remember: true }
  settings.crossCheck = crossCheck
  saveSettings(settings)
  return settings
}

function dialogShim() {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; this.querySelector('button')?.focus() } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')) } },
  })
}

function openSettings(view: Pick<typeof screen, 'getByRole'> = screen) {
  const opener = view.getByRole('button', { name: 'Settings' })
  opener.focus()
  fireEvent.click(opener)
  return within(view.getByRole('dialog'))
}

function storedChange(oldValue: string | null) {
  fireEvent(window, new StorageEvent('storage', {
    key: settingsKey, oldValue, newValue: localStorage.getItem(settingsKey), storageArea: localStorage,
  }))
}

const response = (ids: number[], summary: string, findings: object[] = []) => {
  const content = JSON.stringify({ reviews: ids.map((id) => ({ id, summary: summary + ' ' + id, findings })) })
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }))
}

function copyReport() {
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  return writeText
}

it('forgets a remembered key across two open tabs and clears an already-open draft', async () => {
  dialogShim()
  rememberedSettings()
  const old = localStorage.getItem(settingsKey)
  const tabOne = within(render(<App />).container)
  const tabTwo = within(render(<App />).container)
  const stale = openSettings(tabTwo)
  const source = openSettings(tabOne)
  // The simulated tabs share jsdom's document, so use dialog-scoped fields to avoid duplicate IDs.
  const fields = stale.getByRole('group', { name: 'Primary model' })
  const key = fields.querySelector('input[type="password"]')
  expect(key).toHaveProperty('value', 'primary-sentinel')
  fireEvent.change(fields.querySelector('#primary-model')!, { target: { value: 'edited-model' } })
  fireEvent.click(source.getByRole('button', { name: 'Forget key' }))
  await source.findByText('Key forgotten.')
  storedChange(old)
  expect(key).toHaveProperty('value', '')
  expect(stale.getByRole('checkbox', { name: /Remember key/ })).toHaveProperty('checked', false)
  fireEvent.click(stale.getByRole('button', { name: 'Save settings' }))
  await waitFor(() => expect(tabTwo.queryByRole('dialog')).toBeNull())
  expect(loadSettings().primary).toMatchObject({ key: '', model: 'edited-model' })
  expect(loadSettings().secondary.key).toBe('secondary-sentinel')
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  fireEvent.change(tabTwo.getByRole('main').querySelector('textarea')!, { target: { value: 'Live draft.' } })
  fireEvent.click(tabTwo.getByRole('button', { name: 'Audit' }))
  expect(fetchMock).not.toHaveBeenCalled()
})

it('rejects a stale save even before the storage event is delivered', async () => {
  dialogShim()
  const settings = rememberedSettings()
  render(<App />)
  const dialog = openSettings()
  saveSettings({ ...settings, primary: { ...settings.primary, key: '', remember: false } })
  fireEvent.click(dialog.getByRole('button', { name: 'Save settings' }))
  expect(await dialog.findByText(/Credentials changed in another tab/)).toBeDefined()
  expect(dialog.getByLabelText('API key')).toHaveProperty('value', '')
  expect(loadSettings().primary.key).toBe('')
})

it('reports a failed Forget write in the dialog, in the selected language', async () => {
  dialogShim()
  rememberedSettings()
  localStorage.setItem(languageKey, 'zh')
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Unavailable') })
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: '设置' }))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByRole('option', { name: '兼容 OpenAI 接口' })).toBeDefined()
  fireEvent.click(dialog.getByRole('button', { name: '清除密钥' }))
  expect(await dialog.findByText(/无法更新浏览器存储/)).toBeDefined()
  expect(dialog.getByLabelText('API 密钥')).toHaveProperty('value', '')
  expect(loadSettings().primary.key).toBe('primary-sentinel')
})

it('validates fields, previews the request URL, clears the key at a new origin and restores opener focus', async () => {
  dialogShim()
  rememberedSettings()
  render(<App />)
  const dialog = openSettings()
  const url = dialog.getByLabelText('API base URL')
  const model = dialog.getByLabelText('Model name')
  const key = dialog.getByLabelText('API key')
  const save = dialog.getByRole('button', { name: 'Save settings' })
  expect(dialog.getByText('https://example.test/v1/chat/completions')).toBeDefined()
  fireEvent.change(url, { target: { value: 'https://example.test/v2' } })
  expect(key).toHaveProperty('value', 'primary-sentinel')
  fireEvent.change(url, { target: { value: 'bad URL' } })
  fireEvent.change(model, { target: { value: '' } })
  fireEvent.click(save)
  expect(document.activeElement).toBe(url)
  expect(url.getAttribute('aria-invalid')).toBe('true')
  expect(model.getAttribute('aria-invalid')).toBe('true')
  expect(key).toHaveProperty('value', '')
  fireEvent.change(url, { target: { value: 'https://different.test/v1' } })
  fireEvent.change(model, { target: { value: 'new-model' } })
  fireEvent.click(save)
  expect(document.activeElement).toBe(key)
  fireEvent.change(key, { target: { value: 'new-key' } })
  fireEvent.click(dialog.getByRole('checkbox', { name: /Cross-check/ }))
  const secondary = dialog.getByRole('group', { name: 'Second model' })
  fireEvent.change(within(secondary).getByLabelText('Model name'), { target: { value: '' } })
  fireEvent.click(save)
  expect(document.activeElement).toBe(within(secondary).getByLabelText('Model name'))
  fireEvent.change(within(secondary).getByLabelText('Model name'), { target: { value: 'other' } })
  fireEvent.click(save)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Settings' }))
  expect(loadSettings().primary).toMatchObject({ baseUrl: 'https://different.test/v1', model: 'new-model' })
  const reopened = openSettings()
  fireEvent(reopened.getByRole('heading', { name: 'Settings' }).closest('dialog')!, new Event('cancel', { cancelable: true }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Settings' }))
})

it('clears fixtures after saving a key and preserves live sample findings through Forget and a locale switch', async () => {
  dialogShim()
  const copy = copyReport()
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(response([1, 2, 3, 4], 'Live review'))
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Copy JSON' }))
  expect(JSON.parse(copy.mock.calls[0][0])).toMatchObject({ mode: 'demo', completion: 'complete' })
  const settings = openSettings()
  fireEvent.change(settings.getByLabelText('API base URL'), { target: { value: 'https://example.test/v1' } })
  fireEvent.change(settings.getByLabelText('Model name'), { target: { value: 'audit-model' } })
  fireEvent.change(settings.getByLabelText('API key'), { target: { value: 'test-key' } })
  fireEvent.click(settings.getByRole('button', { name: 'Save settings' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByLabelText('Draft')).toHaveProperty('value', samples.en)
  expect(screen.queryByText('Boiling point depends on pressure.')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Audit' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Audit' })).toHaveProperty('disabled', false))
  expect(screen.getByText('Partial report')).toBeDefined()
  expect(screen.queryByText('Suggested fix')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Audit' }))
  await screen.findByText('Live review 4')
  const forget = openSettings()
  fireEvent.click(forget.getByRole('button', { name: 'Forget key' }))
  await forget.findByText('Key forgotten.')
  fireEvent.click(forget.getByRole('button', { name: 'Close' }))
  fireEvent.click(screen.getByRole('button', { name: '中文' }))
  expect(screen.getByLabelText('草稿')).toHaveProperty('value', samples.en)
  expect(screen.getByText('Live review 4').getAttribute('lang')).toBe('en')
  expect(screen.queryByText('沸点取决于气压。')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '复制 JSON' }))
  expect(JSON.parse(copy.mock.calls.at(-1)![0])).toMatchObject({ mode: 'live', language: 'zh' })
})

it('explains that Forget turns off cross-check and keeps primary audits available', async () => {
  dialogShim()
  rememberedSettings(true)
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response([1], 'Primary'))
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  const dialog = openSettings()
  const secondary = within(dialog.getByRole('group', { name: 'Second model' }))
  fireEvent.click(secondary.getByRole('button', { name: 'Forget key' }))
  await dialog.findByText(/Primary audits can continue/)
  expect(loadSettings()).toMatchObject({ crossCheck: false, secondary: { key: '' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Close' }))
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'One claim.' } })
  fireEvent.click(screen.getByRole('button', { name: 'Audit' }))
  await screen.findByText('Primary 1')
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

it('marks old reviews stale after a second-batch failure and exports all claims with safe run metadata', async () => {
  rememberedSettings()
  const copy = copyReport()
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(response([4, 3, 2, 1], 'Original'))
    .mockResolvedValueOnce(response([5], 'Original'))
    .mockResolvedValueOnce(response([1, 2, 3, 4], 'Rerun'))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'One. Two. Three. Four. Five.' } })
  const audit = screen.getByRole('button', { name: 'Audit' })
  fireEvent.click(audit)
  await screen.findByText('Original 5')
  fireEvent.click(audit)
  await screen.findByText('Primary model · Previous review · Failed')
  const last = screen.getAllByRole('listitem')[4]
  expect(within(last).getByText('Original 5')).toBeDefined()
  expect(within(last).getByText('The provider is overloaded. Wait a moment and try again.')).toBeDefined()
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'accepted' } })
  expect(screen.getByText('Showing 0 of 5 claims')).toBeDefined()
  fireEvent.click(screen.getByRole('button', { name: 'Copy JSON' }))
  const exported = copy.mock.calls[0][0]
  expect(exported).not.toMatch(/primary-sentinel|secondary-sentinel/)
  const report = JSON.parse(exported)
  expect(report).toMatchObject({ mode: 'live', completion: 'partial', language: 'en', version: 2 })
  expect(report.claims).toHaveLength(5)
  expect(report.claims[4]).toMatchObject({
    primaryStage: 'failed', error: 'overloaded',
    run: { time: expect.any(String), language: 'en', primary: { model: 'audit-model', provider: 'compatible' } },
  })
  expect(report.claims[4].primaryRun.id).not.toBe(report.claims[4].run.id)
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(screen.getByText('Showing 5 of 5 claims')).toBeDefined()
  fireEvent.click(screen.getByRole('button', { name: '中文' }))
  fireEvent.click(screen.getByRole('button', { name: '复制 Markdown' }))
  const markdown = copy.mock.calls[1][0]
  expect(markdown).toContain('服务商负载过高')
  expect(markdown).toContain('先前结果')
  expect(markdown).not.toMatch(/primary-sentinel|secondary-sentinel|overloaded/)
})

it('resets a decision only on changed findings and keeps another claim untouched during re-check', async () => {
  rememberedSettings()
  const finding = { severity: 'high', type: 'fact', issue: 'New concern', fix: 'Revise it' }
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(response([2, 1], 'Before'))
    .mockResolvedValueOnce(response([1], 'Same findings'))
    .mockResolvedValueOnce(response([1], 'Changed findings', [finding]))
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'First claim. Second claim.' } })
  fireEvent.click(screen.getByRole('button', { name: 'Audit' }))
  await screen.findByText('Before 2')
  const first = within(screen.getAllByRole('listitem')[0])
  fireEvent.click(first.getByRole('button', { name: 'Accept · Claim 1' }))
  fireEvent.click(first.getByRole('button', { name: 'Re-check · Claim 1' }))
  await first.findByText('Same findings 1')
  expect(first.getByText('Accepted')).toBeDefined()
  expect(first.getByRole('status').textContent).toBe('Audit complete.')
  fireEvent.click(first.getByRole('button', { name: 'Re-check · Claim 1' }))
  await first.findByText('New concern')
  expect(first.getByText('Pending')).toBeDefined()
  expect(screen.getByText('Before 2')).toBeDefined()
  expect(screen.getByText('Results from multiple runs')).toBeDefined()
})

it('keeps completed primary work after cancellation during a secondary response and restores focus', async () => {
  rememberedSettings(true)
  let finish: (data: object) => void = () => {}
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(response([1], 'Primary retained'))
    .mockResolvedValueOnce({ ok: true, json: () => new Promise((resolve) => { finish = resolve }) } as Response)
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'A claim.' } })
  const audit = screen.getByRole('button', { name: 'Audit' })
  audit.focus()
  fireEvent.click(audit)
  fireEvent.click(audit)
  expect(await screen.findByText('Batch 1/1 · Second model (Gemini) · 0/1 claims finished')).toBeDefined()
  const cancel = screen.getByRole('button', { name: 'Cancel audit' })
  cancel.focus()
  fireEvent.click(cancel)
  await act(async () => finish({}))
  expect(screen.getByText(/Completed reviews are retained/)).toBeDefined()
  expect(screen.getByText('Primary retained 1')).toBeDefined()
  expect(screen.getByText('Second model · Review missing · Cancelled')).toBeDefined()
  expect(screen.getByText('Partial report')).toBeDefined()
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(document.activeElement).toBe(audit)
})

it('continues after secondary failure and localizes the retained error on locale switch', async () => {
  rememberedSettings(true)
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(response([1, 2, 3, 4], 'Primary'))
    .mockResolvedValueOnce(new Response(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } })))
    .mockResolvedValueOnce(response([5], 'Primary'))
    .mockResolvedValueOnce(new Response(JSON.stringify({ candidates: [{ content: { parts: [
      { text: JSON.stringify({ reviews: [{ id: 5, summary: 'Secondary complete', findings: [] }] }) },
    ] } }] })))
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'One. Two. Three. Four. Five.' } })
  fireEvent.click(screen.getByRole('button', { name: 'Audit' }))
  await screen.findByText('Matching issue categories')
  expect(screen.getAllByText(/The provider blocked or refused/)).toHaveLength(4)
  fireEvent.click(screen.getByRole('button', { name: '中文' }))
  expect(screen.getAllByText(/服务商拦截或拒绝了审查/)).toHaveLength(4)
  expect(screen.getByText('问题类别匹配')).toBeDefined()
  expect(fetchMock).toHaveBeenCalledTimes(4)
})

it('moves focus when a filtered card disappears and resets filters on sample reload', () => {
  render(<App />)
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'pending' } })
  const accept = screen.getByRole('button', { name: 'Accept · Claim 1' })
  accept.focus()
  fireEvent.click(accept)
  expect(document.activeElement).toBe(screen.getByLabelText('Severity'))
  expect(screen.getByText('Showing 3 of 4 claims')).toBeDefined()
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'accepted' } })
  fireEvent.click(screen.getByRole('button', { name: 'Load sample' }))
  expect(screen.getByText('Showing 4 of 4 claims')).toBeDefined()
})

it('reports a skipped cross-check when saved settings lack the second key', async () => {
  const settings = rememberedSettings(true)
  saveSettings({ ...settings, secondary: { ...settings.secondary, key: '', remember: false } })
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response([1], 'Primary'))
  const copy = copyReport()
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  expect(screen.getByText(/Primary audit only/)).toBeDefined()
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'One claim.' } })
  fireEvent.click(screen.getByRole('button', { name: 'Audit' }))
  await screen.findByText('Primary 1')
  expect(screen.getByText('Second model · Review missing · Skipped')).toBeDefined()
  expect(fetchMock).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: 'Copy JSON' }))
  expect(JSON.parse(copy.mock.calls[0][0])).toMatchObject({
    completion: 'partial', claims: [{ run: { secondaryUnavailable: true }, secondaryStage: 'skipped' }],
  })
})

it('downloads both formats with stable filenames', () => {
  const makeUrl = vi.fn().mockReturnValue('blob:report')
  class DownloadUrl extends URL {
    static createObjectURL = makeUrl
    static revokeObjectURL = vi.fn()
  }
  vi.stubGlobal('URL', DownloadUrl)
  vi.useFakeTimers()
  try {
    const filenames: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      filenames.push(this.download)
    })
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Download Markdown' }))
    fireEvent.click(screen.getByRole('button', { name: 'Download JSON' }))
    expect(filenames).toEqual(['claimaudit-report.md', 'claimaudit-report.json'])
    expect(makeUrl.mock.calls.map(([blob]) => (blob as Blob).type)).toEqual(['text/markdown;charset=utf-8', 'application/json'])
    vi.runAllTimers()
    expect(DownloadUrl.revokeObjectURL).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

it('exports CSV via download (with UTF-8 BOM) and clipboard in both locales', async () => {
  const copy = copyReport()
  const blobs: Blob[] = []
  const makeUrl = vi.fn((blob: Blob) => { blobs.push(blob); return 'blob:csv' })
  class DownloadUrl extends URL {
    static createObjectURL = makeUrl
    static revokeObjectURL = vi.fn()
  }
  vi.stubGlobal('URL', DownloadUrl)
  const filenames: string[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    filenames.push(this.download)
  })
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Copy CSV' }))
  await screen.findByText('Report copied.')
  expect(copy.mock.calls[0][0]).toMatch(/^Claim ID,Claim,Status,/)
  expect(copy.mock.calls[0][0].startsWith('\uFEFF')).toBe(false)
  expect(copy.mock.calls[0][0].split('\r\n')).toHaveLength(5)
  fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }))
  expect(filenames).toEqual(['claimaudit-report.csv'])
  expect(blobs[0].type).toBe('text/csv;charset=utf-8')
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blobs[0])
  })
  const bytes = new Uint8Array(buffer)
  expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
  const downloaded = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
  expect(downloaded.startsWith('\uFEFF')).toBe(true)
  expect(downloaded.slice(1)).toBe(copy.mock.calls[0][0])
  fireEvent.click(screen.getByRole('button', { name: '中文' }))
  fireEvent.click(screen.getByRole('button', { name: '复制 CSV' }))
  await screen.findByText('报告已复制。')
  expect(copy.mock.calls[1][0]).toMatch(/^论断编号,论断,状态,/)
})

it('separates provenance in CSV when a failed re-check uses a different model', async () => {
  dialogShim()
  rememberedSettings()
  const copy = copyReport()
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(response([1], 'Initial', [{ severity: 'high', type: 'fact', issue: 'Original finding', fix: 'Original fix' }]))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'A claim.' } })
  fireEvent.click(screen.getByRole('button', { name: 'Audit' }))
  await screen.findByText('Original finding')
  const dialog = openSettings()
  const primary = within(dialog.getByRole('group', { name: 'Primary model' }))
  fireEvent.change(primary.getByLabelText('Provider'), { target: { value: 'gemini' } })
  fireEvent.change(primary.getByLabelText('Model name'), { target: { value: 'retry-model' } })
  fireEvent.change(primary.getByLabelText('API key'), { target: { value: 'gemini-key' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Save settings' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: 'Re-check · Claim 1' }))
  await screen.findByText('Primary model · Previous review · Failed')
  fireEvent.click(screen.getByRole('button', { name: 'Copy CSV' }))
  await screen.findByText('Report copied.')
  const rows = copy.mock.calls[0][0].split('\r\n')
  expect(rows).toEqual([
    'Claim ID,Claim,Status,Reviewer,Provider,Model name,Review status,Summary,Severity,Issue type,Issue,Suggested fix,Comparison,Error',
    '1,A claim.,Pending,Primary model,OpenAI-compatible,audit-model,Previous review · Completed,Initial 1,High,Fact,Original finding,Original fix,,',
    '1,A claim.,Pending,Primary model,Gemini,retry-model,Latest attempt · Failed,,,,,,,The provider is overloaded. Wait a moment and try again.',
  ])
})
