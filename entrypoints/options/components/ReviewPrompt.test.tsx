import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createRoot, type Root } from 'react-dom/client'
import { reviewPrompt } from '@/lib/review'
import { ReviewPrompt } from './ReviewPrompt'

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000
const flush = () => new Promise((r) => setTimeout(r, 40))

function createMemoryArea(store: Record<string, unknown>) {
  return {
    get: vi.fn(async (keys?: string | string[]) => {
      if (!keys) return { ...store }
      const list = Array.isArray(keys) ? keys : [keys]
      const out: Record<string, unknown> = {}
      for (const key of list) {
        if (key in store) out[key] = store[key]
      }
      return out
    }),
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(store, items)
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys]
      for (const key of list) delete store[key]
    }),
  }
}

describe('ReviewPrompt', () => {
  let container: HTMLDivElement
  let root: Root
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
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(() => {
    root.unmount()
    container.remove()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('does not render when the user has not reached the milestone', async () => {
    root.render(<ReviewPrompt />)
    await flush()

    expect(
      container.querySelector('[aria-label="Review Input Translator"]'),
    ).toBeNull()
  })

  it('renders when eligible (including legacy translationCount) and persists reviewed state on click', async () => {
    localStore['review-usage'] = {
      installedAt: Date.now() - SEVEN_DAYS_MS - 1000,
      translationCount: 15,
    }

    root.render(<ReviewPrompt />)
    await flush()

    const region = container.querySelector(
      '[aria-label="Review Input Translator"]',
    )
    expect(region).not.toBeNull()

    const links = Array.from(container.querySelectorAll('a'))
    const rateLink = links.find((a) => a.textContent?.includes('Leave a Review'))
    const feedbackLink = links.find((a) =>
      a.textContent?.includes('Send Feedback'),
    )
    expect(rateLink).toBeDefined()
    expect(feedbackLink).toBeDefined()

    rateLink!.addEventListener('click', (e) => e.preventDefault())
    await userEvent.click(rateLink!)
    await flush()

    expect(
      container.querySelector('[aria-label="Review Input Translator"]'),
    ).toBeNull()
    expect(syncStore['extport-review-state']).toEqual({ status: 'reviewed' })
  })

  it('snoozes on first close click and persists snoozeCount', async () => {
    localStore['extport-review-usage'] = {
      installedAt: Date.now() - SEVEN_DAYS_MS - 1000,
      actions: 15,
      activeDays: [],
    }

    root.render(<ReviewPrompt />)
    await flush()

    const laterBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Later',
    )
    expect(laterBtn).toBeUndefined()

    const closeBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Close review prompt"]',
    )
    expect(closeBtn).not.toBeNull()

    await userEvent.click(closeBtn!)
    await flush()

    expect(
      container.querySelector('[aria-label="Review Input Translator"]'),
    ).toBeNull()
    expect(syncStore['extport-review-state']).toMatchObject({
      status: 'snoozed',
      snoozeCount: 1,
    })
  })

  it('permanently dismisses on second close click after snooze expires', async () => {
    localStore['extport-review-usage'] = {
      installedAt: Date.now() - SEVEN_DAYS_MS - 1000,
      actions: 15,
      activeDays: [],
    }
    syncStore['extport-review-state'] = {
      status: 'snoozed',
      snoozedUntil: Date.now() - 1000,
      snoozeCount: 1,
    }

    root.render(<ReviewPrompt />)
    await flush()

    const closeBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Close review prompt"]',
    )
    expect(closeBtn).not.toBeNull()

    await userEvent.click(closeBtn!)
    await flush()

    expect(
      container.querySelector('[aria-label="Review Input Translator"]'),
    ).toBeNull()
    expect(syncStore['extport-review-state']).toEqual({
      status: 'dismissed',
      snoozeCount: 2,
    })
  })
})
