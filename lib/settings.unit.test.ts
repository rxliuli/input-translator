import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_TIMEOUT_SECONDS,
  MAX_TIMEOUT_SECONDS,
  MIN_TIMEOUT_SECONDS,
  getDefaultSettings,
  getMergedSettings,
  getSettings,
  resolveTimeoutMs,
  setSyncSettings,
} from './settings'

describe('resolveTimeoutMs', () => {
  it('returns default 5000ms for undefined, non-finite, or non-positive values', () => {
    expect(DEFAULT_TIMEOUT_SECONDS).toBe(5)
    expect(MIN_TIMEOUT_SECONDS).toBe(1)
    expect(MAX_TIMEOUT_SECONDS).toBe(60)

    expect(resolveTimeoutMs()).toBe(5000)
    expect(resolveTimeoutMs(undefined)).toBe(5000)
    expect(resolveTimeoutMs(Number.NaN)).toBe(5000)
    expect(resolveTimeoutMs(Number.POSITIVE_INFINITY)).toBe(5000)
    expect(resolveTimeoutMs(Number.NEGATIVE_INFINITY)).toBe(5000)
    expect(resolveTimeoutMs(0)).toBe(5000)
    expect(resolveTimeoutMs(-1)).toBe(5000)
    expect(resolveTimeoutMs(-60)).toBe(5000)
  })

  it('clamps positive values to [1, 60] seconds and returns milliseconds', () => {
    expect(resolveTimeoutMs(0.5)).toBe(1000)
    expect(resolveTimeoutMs(1)).toBe(1000)
    expect(resolveTimeoutMs(2.5)).toBe(2500)
    expect(resolveTimeoutMs(5)).toBe(5000)
    expect(resolveTimeoutMs(15)).toBe(15000)
    expect(resolveTimeoutMs(60)).toBe(60000)
    expect(resolveTimeoutMs(61)).toBe(60000)
    expect(resolveTimeoutMs(999)).toBe(60000)
  })
})

describe('settings storage for timeout', () => {
  let store: Record<string, unknown>
  let getMock: ReturnType<typeof vi.fn>
  let setMock: ReturnType<typeof vi.fn>
  let removeMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    store = {}
    getMock = vi.fn(async (keys?: string | string[]) => {
      if (!keys) return { ...store }
      const list = Array.isArray(keys) ? keys : [keys]
      const result: Record<string, unknown> = {}
      for (const key of list) {
        if (key in store) result[key] = store[key]
      }
      return result
    })
    setMock = vi.fn(async (items: Record<string, unknown>) => {
      // Simulate real browser.storage.sync.set ignoring undefined keys
      for (const [k, v] of Object.entries(items)) {
        if (v !== undefined) {
          store[k] = v
        }
      }
    })
    removeMock = vi.fn(async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys]
      for (const k of list) {
        delete store[k]
      }
    })

    vi.stubGlobal('browser', {
      storage: {
        sync: {
          get: getMock,
          set: setMock,
          remove: removeMock,
        },
      },
    })
  })

  it('includes timeout in default settings and getSettings keys', async () => {
    expect(getDefaultSettings().timeout).toBe(DEFAULT_TIMEOUT_SECONDS)

    store.timeout = 12
    const loaded = await getSettings()
    expect(loaded.timeout).toBe(12)
    expect(getMock).toHaveBeenCalledWith(expect.arrayContaining(['timeout']))
  })

  it('explicitly removes timeout when setSyncSettings receives timeout: undefined', async () => {
    await setSyncSettings({ to: 'zh', timeout: 15 })
    expect(store).toEqual({ to: 'zh', timeout: 15 })
    expect(removeMock).not.toHaveBeenCalled()

    setMock.mockClear()
    removeMock.mockClear()

    await setSyncSettings({ to: 'ja', timeout: undefined })
    expect(setMock).toHaveBeenCalledWith({ to: 'ja' })
    expect(removeMock).toHaveBeenCalledWith('timeout')
    expect('timeout' in store).toBe(false)
    expect(store.to).toBe('ja')

    const merged = await getMergedSettings()
    expect(merged.timeout).toBe(DEFAULT_TIMEOUT_SECONDS)
  })

  it('skips storage.sync.set when only timeout: undefined is passed', async () => {
    store.timeout = 20

    await setSyncSettings({ timeout: undefined })
    expect(setMock).not.toHaveBeenCalled()
    expect(removeMock).toHaveBeenCalledWith('timeout')
    expect('timeout' in store).toBe(false)
  })
})
