import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createRoot, type Root } from 'react-dom/client'
import {
  resetReviewThresholdCache,
  REVIEW_MIN_AGE_MS,
  REVIEW_MIN_TRANSLATIONS,
  REVIEW_STATE_KEY,
  REVIEW_USAGE_KEY,
} from '@/lib/review'
import { ReviewPrompt } from './ReviewPrompt'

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
      runtime: { id: 'namibphobdcighbjjojlhcflpnhobjeo' },
    })
    resetReviewThresholdCache()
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

  it('renders when eligible and hides + persists reviewed state on click', async () => {
    localStore[REVIEW_USAGE_KEY] = {
      installedAt: Date.now() - REVIEW_MIN_AGE_MS - 1000,
      translationCount: REVIEW_MIN_TRANSLATIONS,
    }

    root.render(<ReviewPrompt />)
    await flush()

    const region = container.querySelector('[aria-label="Review Input Translator"]')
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
    expect(syncStore[REVIEW_STATE_KEY]).toEqual({ status: 'reviewed' })
  })

  it('snoozes on Later click and persists snoozeCount', async () => {
    localStore[REVIEW_USAGE_KEY] = {
      installedAt: Date.now() - REVIEW_MIN_AGE_MS - 1000,
      translationCount: REVIEW_MIN_TRANSLATIONS,
    }

    root.render(<ReviewPrompt />)
    await flush()

    const laterBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Later',
    )
    expect(laterBtn).toBeDefined()

    await userEvent.click(laterBtn!)
    await flush()

    expect(
      container.querySelector('[aria-label="Review Input Translator"]'),
    ).toBeNull()
    expect(syncStore[REVIEW_STATE_KEY]).toMatchObject({
      status: 'snoozed',
      snoozeCount: 1,
    })
  })

  it('permanently dismisses when clicking the close button', async () => {
    localStore[REVIEW_USAGE_KEY] = {
      installedAt: Date.now() - REVIEW_MIN_AGE_MS - 1000,
      translationCount: REVIEW_MIN_TRANSLATIONS,
    }

    root.render(<ReviewPrompt />)
    await flush()

    const dismissBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Dismiss review prompt"]',
    )
    expect(dismissBtn).not.toBeNull()

    await userEvent.click(dismissBtn!)
    await flush()

    expect(
      container.querySelector('[aria-label="Review Input Translator"]'),
    ).toBeNull()
    expect(syncStore[REVIEW_STATE_KEY]).toEqual({ status: 'dismissed' })
  })
})
