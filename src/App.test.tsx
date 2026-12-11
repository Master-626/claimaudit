import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import { samples } from './demo'
import { defaultSettings, languageKey, loadSettings, saveSettings, settingsKey } from './settings'

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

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
  fireEvent.click(within(first).getByRole('button', { name: 'Accept' }))
  expect(within(first).getByText('Accepted')).toBeDefined()
  fireEvent.click(within(first).getByRole('button', { name: 'Re-check' }))
  expect(within(first).getByText('Accepted')).toBeDefined()
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'accepted' } })
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: '中文' }))
  expect(screen.getByText('演示模式')).toBeDefined()
  expect(localStorage.getItem(languageKey)).toBe('zh')
  expect(fetchMock).not.toHaveBeenCalled()
})

it('can audit a draft with independent providers and displays their disagreement', async () => {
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
  expect(await screen.findByText('Second model · Disagreement')).toBeDefined()
  expect(screen.getByText('Primary response')).toBeDefined()
  expect(fetchMock).toHaveBeenCalledTimes(2)
})
