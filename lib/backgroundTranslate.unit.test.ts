import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBackgroundTranslateHandler } from './backgroundTranslate'
import { ApiError } from './translate/imp'
import type { Settings } from './settings'
import type { Translator } from './translate/types'

describe('createBackgroundTranslateHandler', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  function setup(options?: {
    settings?: Settings
    translate?: Translator['translate']
    getMergedSettings?: () => Promise<Settings>
  }) {
    const updateRecentLanguages = vi.fn(async () => {})
    const translator: Translator = {
      name: options?.settings?.engine ?? 'google',
      translate:
        options?.translate ??
        vi.fn(async (text: string) => `[translated] ${text}`),
    }
    const handler = createBackgroundTranslateHandler({
      getMergedSettings:
        options?.getMergedSettings ??
        (async () => ({
          to: 'zh',
          engine: 'google',
          timeout: 2,
          ...options?.settings,
        })),
      getTranslator: () => translator,
      updateRecentLanguages,
    })
    return { handler, translator, updateRecentLanguages }
  }

  it('translates successfully, updates recent languages, and cleans up activeTranslations', async () => {
    const { handler, updateRecentLanguages } = setup()

    const result = await handler.translateText({
      text: 'hello',
      requestId: 'req-1',
    })

    expect(result).toEqual({ ok: true, text: '[translated] hello' })
    expect(updateRecentLanguages).toHaveBeenCalledWith('zh')
    expect(handler.activeTranslations.size).toBe(0)
  })

  it('aborts the translator and returns reason: timeout when timeout elapses', async () => {
    let seenSignal: AbortSignal | undefined
    const { handler, updateRecentLanguages } = setup({
      settings: { timeout: 2 },
      translate: (_text, { signal }) => {
        seenSignal = signal
        return new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'))
          })
        })
      },
    })

    const promise = handler.translateText({
      text: 'slow',
      requestId: 'req-timeout',
    })

    await vi.advanceTimersByTimeAsync(2000)
    const result = await promise

    expect(seenSignal?.aborted).toBe(true)
    expect(result).toEqual({
      ok: false,
      error: 'Translation timed out',
      reason: 'timeout',
    })
    expect(updateRecentLanguages).not.toHaveBeenCalled()
    expect(handler.activeTranslations.size).toBe(0)
  })

  it('aborts the translator and returns reason: aborted when cancelTranslate is called', async () => {
    let seenSignal: AbortSignal | undefined
    const { handler, updateRecentLanguages } = setup({
      settings: { timeout: 10 },
      translate: (_text, { signal }) => {
        seenSignal = signal
        return new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'))
          })
        })
      },
    })

    const promise = handler.translateText({
      text: 'hello',
      requestId: 'req-cancel',
    })

    // Flush getMergedSettings microtask so translate is in flight
    await Promise.resolve()
    expect(handler.activeTranslations.has('req-cancel')).toBe(true)

    handler.cancelTranslate('req-cancel')
    expect(seenSignal?.aborted).toBe(true)

    const result = await promise
    expect(result).toEqual({
      ok: false,
      error: 'Cancelled',
      reason: 'aborted',
    })
    expect(updateRecentLanguages).not.toHaveBeenCalled()
    expect(handler.activeTranslations.size).toBe(0)
  })

  it('returns reason: aborted without calling translator if cancelled before settings resolve', async () => {
    let resolveSettings!: (s: Settings) => void
    const translateSpy = vi.fn(async () => 'should not run')
    const { handler, updateRecentLanguages } = setup({
      getMergedSettings: () =>
        new Promise((resolve) => {
          resolveSettings = resolve
        }),
      translate: translateSpy,
    })

    const promise = handler.translateText({
      text: 'hello',
      requestId: 'req-early-cancel',
    })

    handler.cancelTranslate('req-early-cancel')
    resolveSettings({ to: 'zh', engine: 'google', timeout: 5 })

    const result = await promise
    expect(result).toEqual({
      ok: false,
      error: 'Cancelled',
      reason: 'aborted',
    })
    expect(translateSpy).not.toHaveBeenCalled()
    expect(updateRecentLanguages).not.toHaveBeenCalled()
    expect(handler.activeTranslations.size).toBe(0)
  })

  it('preserves humanized Imp errors with reason: error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { handler, updateRecentLanguages } = setup({
      settings: { engine: 'imp', to: 'zh', timeout: 5 },
      translate: async () => {
        throw new ApiError('insufficient balance', 402)
      },
    })

    const result = await handler.translateText({
      text: 'hello',
      requestId: 'req-imp-402',
    })

    expect(result).toEqual({
      ok: false,
      error: 'Insufficient credits — top up at https://imp.rxliuli.com/buy',
      reason: 'error',
    })
    expect(updateRecentLanguages).not.toHaveBeenCalled()
    expect(handler.activeTranslations.size).toBe(0)
  })

  it('returns reason: error for generic translator errors', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { handler } = setup({
      translate: async () => {
        throw new Error('Google translate failed: 500')
      },
    })

    const result = await handler.translateText({
      text: 'hello',
      requestId: 'req-err',
    })

    expect(result).toEqual({
      ok: false,
      error: 'Google translate failed: 500',
      reason: 'error',
    })
    expect(handler.activeTranslations.size).toBe(0)
  })
})
