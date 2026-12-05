import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ensureReviewInstallTime,
  getReviewPromptMeta,
  getStoreReviewUrl,
  markReviewDismissed,
  markReviewReviewed,
  recordTranslationSuccess,
  resetReviewThresholdCache,
  REVIEW_MIN_AGE_MS,
  REVIEW_MIN_TRANSLATIONS,
  REVIEW_SNOOZE_MS,
  REVIEW_STATE_KEY,
  REVIEW_USAGE_KEY,
  snoozeReviewPrompt,
  STORE_REVIEW_URLS,
} from './review'

function createMemoryArea(store: Record<string, unknown>) {
  return {
    get: vi.fn(async (keys?: string | string[]) => {
      if (!keys) return { ...store }
      const list = Array.isArray(keys) ? keys : [keys]
      const out: Record<string, unknown> = {}
      for (const k of list) {
        if (k in store) out[k] = store[k]
      }
      return out
    }),
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(store, items)
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys]
      for (const k of list) delete store[k]
    }),
  }
}

describe('input-translator review prompt logic', () => {
  const T0 = 1_700_000_000_000
  let localStore: Record<string, unknown>
  let syncStore: Record<string, unknown>
  let localArea: ReturnType<typeof createMemoryArea>
  let syncArea: ReturnType<typeof createMemoryArea>

  beforeEach(() => {
    localStore = {}
    syncStore = {}
    localArea = createMemoryArea(localStore)
    syncArea = createMemoryArea(syncStore)
    vi.stubGlobal('browser', {
      storage: {
        local: localArea,
        sync: syncArea,
      },
      runtime: { id: 'namibphobdcighbjjojlhcflpnhobjeo' },
    })
    resetReviewThresholdCache()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('initializes installedAt once and preserves it on subsequent calls', async () => {
    const first = await ensureReviewInstallTime(T0)
    expect(first).toEqual({ installedAt: T0, translationCount: 0 })

    const second = await ensureReviewInstallTime(T0 + 60_000)
    expect(second).toEqual({ installedAt: T0, translationCount: 0 })
  })

  it('increments translationCount up to REVIEW_MIN_TRANSLATIONS and stops writing afterward', async () => {
    await ensureReviewInstallTime(T0)
    localArea.set.mockClear()

    for (let i = 0; i < REVIEW_MIN_TRANSLATIONS + 5; i++) {
      await recordTranslationSuccess(T0 + i * 1000)
    }

    expect(localArea.set).toHaveBeenCalledTimes(REVIEW_MIN_TRANSLATIONS)
    expect(localStore[REVIEW_USAGE_KEY]).toEqual({
      installedAt: T0,
      translationCount: REVIEW_MIN_TRANSLATIONS,
    })
  })

  it('stays hidden until both min age and min translations are met', async () => {
    await ensureReviewInstallTime(T0)

    // Enough age, not enough translations
    expect(
      await getReviewPromptMeta(T0 + REVIEW_MIN_AGE_MS + 1000),
    ).toMatchObject({ visible: false })

    // Enough translations, not enough age
    for (let i = 0; i < REVIEW_MIN_TRANSLATIONS; i++) {
      await recordTranslationSuccess(T0 + i * 1000)
    }
    expect(
      await getReviewPromptMeta(T0 + REVIEW_MIN_AGE_MS - 1000),
    ).toMatchObject({ visible: false })

    // Both met
    expect(await getReviewPromptMeta(T0 + REVIEW_MIN_AGE_MS)).toEqual({
      visible: true,
      canSnooze: true,
      translationCount: REVIEW_MIN_TRANSLATIONS,
    })
  })

  it('hides permanently after marking reviewed or dismissed', async () => {
    localStore[REVIEW_USAGE_KEY] = {
      installedAt: T0,
      translationCount: REVIEW_MIN_TRANSLATIONS,
    }

    await markReviewReviewed()
    expect(
      await getReviewPromptMeta(T0 + REVIEW_MIN_AGE_MS * 10),
    ).toMatchObject({ visible: false })

    delete syncStore[REVIEW_STATE_KEY]
    await markReviewDismissed()
    expect(
      await getReviewPromptMeta(T0 + REVIEW_MIN_AGE_MS * 10),
    ).toMatchObject({ visible: false })
  })

  it('supports snoozing once for 14 days and disables further snoozes', async () => {
    const eligibleAt = T0 + REVIEW_MIN_AGE_MS
    localStore[REVIEW_USAGE_KEY] = {
      installedAt: T0,
      translationCount: REVIEW_MIN_TRANSLATIONS,
    }

    await snoozeReviewPrompt(eligibleAt)

    // Hidden during cooldown
    expect(
      await getReviewPromptMeta(eligibleAt + REVIEW_SNOOZE_MS - 1000),
    ).toMatchObject({ visible: false })

    // Visible again after cooldown, without snooze button
    expect(await getReviewPromptMeta(eligibleAt + REVIEW_SNOOZE_MS)).toEqual({
      visible: true,
      canSnooze: false,
      translationCount: REVIEW_MIN_TRANSLATIONS,
    })

    // Calling snooze again exceeds max snoozes and permanently dismisses
    await snoozeReviewPrompt(eligibleAt + REVIEW_SNOOZE_MS)
    expect(
      await getReviewPromptMeta(eligibleAt + REVIEW_SNOOZE_MS * 5),
    ).toMatchObject({ visible: false })
  })

  it('falls back to local storage when sync storage fails', async () => {
    localStore[REVIEW_USAGE_KEY] = {
      installedAt: T0,
      translationCount: REVIEW_MIN_TRANSLATIONS,
    }
    syncArea.set.mockRejectedValueOnce(new Error('sync disabled'))
    syncArea.get.mockRejectedValueOnce(new Error('sync disabled'))

    await markReviewDismissed()
    expect(localStore[REVIEW_STATE_KEY]).toEqual({ status: 'dismissed' })
    expect(
      await getReviewPromptMeta(T0 + REVIEW_MIN_AGE_MS * 2),
    ).toMatchObject({ visible: false })
  })

  it('returns the right store review URL per browser', () => {
    expect(getStoreReviewUrl({ browserTarget: 'chrome' })).toBe(
      STORE_REVIEW_URLS.chrome,
    )
    expect(getStoreReviewUrl({ browserTarget: 'edge' })).toBe(
      STORE_REVIEW_URLS.edge,
    )
    expect(getStoreReviewUrl({ browserTarget: 'firefox' })).toBe(
      STORE_REVIEW_URLS.firefox,
    )
    expect(getStoreReviewUrl({ browserTarget: 'safari' })).toBe(
      STORE_REVIEW_URLS.safari,
    )
    expect(
      getStoreReviewUrl({
        runtimeId: 'goellcedmbnelaoihnjabagfdajllejl',
      }),
    ).toBe(STORE_REVIEW_URLS.edge)
    expect(
      getStoreReviewUrl({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0',
      }),
    ).toBe(STORE_REVIEW_URLS.edge)
    expect(
      getStoreReviewUrl({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/120.0.0.0 Safari/537.36',
      }),
    ).toBe(STORE_REVIEW_URLS.chrome)
  })
})
