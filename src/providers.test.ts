import { afterEach, expect, it, vi } from 'vitest'
import { splitClaims } from './audit'
import { requestAudit } from './providers'
import type { Provider } from './settings'

const payload = JSON.stringify({ reviews: [{ id: 1, summary: 'Checked', findings: [] }] })
const claims = splitClaims('An example.')
const cases = [
  {
    provider: 'compatible', url: 'https://example.test/v1/chat/completions',
    headers: { Authorization: 'Bearer compatible-secret' },
    body: { model: 'example', messages: [{ role: 'system' }, { role: 'user' }] },
    response: { choices: [{ message: { content: payload } }] },
  },
  {
    provider: 'gemini', url: 'https://generativelanguage.googleapis.com/v1beta/models/example:generateContent',
    headers: { 'x-goog-api-key': 'gemini-secret' },
    body: { contents: [{ role: 'user' }], generationConfig: { responseMimeType: 'application/json' } },
    response: { candidates: [{ content: { parts: [{ text: payload }] } }] },
  },
  {
    provider: 'anthropic', url: 'https://api.anthropic.com/v1/messages',
    headers: { 'x-api-key': 'anthropic-secret', 'anthropic-dangerous-direct-browser-access': 'true', 'anthropic-version': '2023-06-01' },
    body: { model: 'example', max_tokens: 4096, messages: [{ role: 'user' }] },
    response: { content: [{ type: 'text', text: payload }] },
  },
] as const

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

it.each(cases)('sends only the matching key and body for $provider', async ({ provider, url, headers, body, response }) => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(response)))
  vi.stubGlobal('fetch', fetchMock)
  const key = `${provider}-secret`
  const reviews = await requestAudit({ provider, baseUrl: 'https://example.test/v1/', model: 'example', key, remember: false }, claims, 'en')
  expect(reviews.get(1)?.summary).toBe('Checked')
  expect(fetchMock).toHaveBeenCalledTimes(1)
  const [target, options] = fetchMock.mock.calls[0]
  expect(target).toBe(url)
  expect(String(target)).not.toContain(key)
  expect(options).toMatchObject({ method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, redirect: 'error', credentials: 'omit' })
  expect(JSON.parse(String(options?.body))).toMatchObject(body)
  expect(options?.body).not.toContain(key)
  expect(options?.body).toContain(claims[0].text)
  const credentialHeaders = Object.keys(options?.headers ?? {}).filter((name) => ['Authorization', 'x-goog-api-key', 'x-api-key'].includes(name))
  expect(credentialHeaders).toHaveLength(1)
})

const config = { provider: 'compatible' as Provider, baseUrl: 'https://example.test/v1', model: 'example', key: 'secret', remember: false }

it.each([[401, 'badKey'], [429, 'rateLimit'], [404, 'notFound']])('translates HTTP %s', async (status, error) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status })))
  await expect(requestAudit(config, claims, 'en')).rejects.toThrow(error)
})

it('reports network errors and rejects invalid URLs before sending a key', async () => {
  const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
  vi.stubGlobal('fetch', fetchMock)
  await expect(requestAudit({ ...config, baseUrl: 'http://example.test' }, claims, 'en')).rejects.toThrow('invalidUrl')
  expect(fetchMock).not.toHaveBeenCalled()
  await expect(requestAudit(config, claims, 'en')).rejects.toThrow('network')
})

it('supports cancelling a request and times out an unanswered request', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', vi.fn((_url: string, options: RequestInit) => new Promise((_, reject) => {
    options.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
  })))
  const controller = new AbortController()
  const cancelled = expect(requestAudit(config, claims, 'en', controller.signal)).rejects.toThrow('cancelled')
  controller.abort()
  await cancelled
  const timeout = expect(requestAudit(config, claims, 'en')).rejects.toThrow('timeout')
  await vi.advanceTimersByTimeAsync(45_000)
  await timeout
})
