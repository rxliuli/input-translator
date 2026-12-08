import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reviewPrompt } from './review'

const DAY_MS = 24 * 60 * 60 * 1000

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

describe('input-translator reviewPrompt config & migration', () => {
  const T0 = 1_700_000_000_000
  let localStore: Record<string, unknown>
  let syncStore: Record<string, unknown>

  beforeEach(() => {
    localStore = {}
    syncStore = {}
    vi.stubGlobal('browser', {
      storage: {
        local: createMemoryArea(localStore),
        sync: createMemoryArea(syncStore),
      },
      runtime: {
        id: 'namibphobdcighbjjojlhcflpnhobjeo',
        getURL: () => 'chrome-extension://namibphobdcighbjjojlhcflpnhobjeo/',
      },
    })
    reviewPrompt.resetSessionCache()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('unlocks after 7 days and 15 translations under extport-review-usage', async () => {
    await reviewPrompt.ensureInstalled(T0)
    for (let i = 0; i < 15; i++) {
      await reviewPrompt.recordAction(T0 + i * 1000)
    }

    expect((await reviewPrompt.getMeta(T0 + 6 * DAY_MS)).visible).toBe(false)
    expect(await reviewPrompt.getMeta(T0 + 7 * DAY_MS)).toMatchObject({
      visible: true,
      canSnooze: true,
      actions: 15,
      reviewUrl:
        'https://chromewebstore.google.com/detail/namibphobdcighbjjojlhcflpnhobjeo/reviews',
    })
  })

  it('migrates legacy review-usage (translationCount) into extport-review-usage', async () => {
    localStore['review-usage'] = { installedAt: T0, translationCount: 15 }

    const meta = await reviewPrompt.getMeta(T0 + 7 * DAY_MS)
    expect(meta.visible).toBe(true)
    expect(meta.actions).toBe(15)
    expect(localStore['extport-review-usage']).toEqual({
      installedAt: T0,
      actions: 15,
      activeDays: [],
    })
    expect(localStore['review-usage']).toBeUndefined()
  })

  it('auto-detects Edge from the Edge extension ID embedded in urls.edge', () => {
    vi.stubGlobal('browser', {
      storage: {
        local: createMemoryArea(localStore),
        sync: createMemoryArea(syncStore),
      },
      runtime: {
        id: 'goellcedmbnelaoihnjabagfdajllejl',
        getURL: () => 'chrome-extension://goellcedmbnelaoihnjabagfdajllejl/',
      },
    })
    expect(reviewPrompt.getStoreReviewUrl()).toBe(
      'https://microsoftedge.microsoft.com/addons/detail/goellcedmbnelaoihnjabagfdajllejl',
    )
  })
})
