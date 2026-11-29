import { beforeEach, describe, expect, it, vi } from 'vitest'

describe('openai translator', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.restoreAllMocks()
  })

  function stubSettings(partial: Record<string, unknown>) {
    vi.stubGlobal('browser', {
      storage: {
        sync: {
          get: async () => partial,
          set: async () => {},
        },
      },
    })
  }

  it('forwards AbortSignal to /responses for new OpenAI models and rejects on abort', async () => {
    stubSettings({
      apiKey: 'sk-test',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4.1-mini',
    })
    const controller = new AbortController()
    let onFetchCalled!: () => void
    const fetchCalled = new Promise<void>((resolve) => {
      onFetchCalled = resolve
    })
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      expect(url).toBe('https://api.openai.com/v1/responses')
      expect(init?.signal).toBe(controller.signal)
      onFetchCalled()
      if (init?.signal?.aborted) {
        return Promise.reject(new DOMException('Aborted', 'AbortError'))
      }
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'))
        })
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const { openai } = await import('./openai')
    const promise = openai.translate('Hello', {
      to: 'zh',
      signal: controller.signal,
    })
    await fetchCalled
    controller.abort()
    await expect(promise).rejects.toThrow('Aborted')
  })

  it('forwards AbortSignal to /chat/completions for compatible/legacy endpoints and rejects on abort', async () => {
    stubSettings({
      apiKey: 'sk-test',
      baseUrl: 'https://custom.example.com/v1',
      model: 'gpt-4o-mini',
    })
    const controller = new AbortController()
    let onFetchCalled!: () => void
    const fetchCalled = new Promise<void>((resolve) => {
      onFetchCalled = resolve
    })
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      expect(url).toBe('https://custom.example.com/v1/chat/completions')
      expect(init?.signal).toBe(controller.signal)
      onFetchCalled()
      if (init?.signal?.aborted) {
        return Promise.reject(new DOMException('Aborted', 'AbortError'))
      }
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'))
        })
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const { openai } = await import('./openai')
    const promise = openai.translate('Hello', {
      to: 'zh',
      signal: controller.signal,
    })
    await fetchCalled
    controller.abort()
    await expect(promise).rejects.toThrow('Aborted')
  })
})
