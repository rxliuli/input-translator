import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createRoot, type Root } from 'react-dom/client'
import { IndexPage } from './IndexPage'

const flush = () => new Promise((r) => setTimeout(r, 40))

describe('IndexPage timeout setting', () => {
  let container: HTMLDivElement
  let root: Root
  let store: Record<string, unknown>
  let setMock: ReturnType<typeof vi.fn>
  let removeMock: ReturnType<typeof vi.fn>
  let listeners: Array<() => void>

  beforeEach(async () => {
    store = {}
    listeners = []
    setMock = vi.fn(async (items: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(items)) {
        if (v !== undefined) store[k] = v
      }
      for (const fn of listeners) fn()
    })
    removeMock = vi.fn(async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys]
      for (const k of list) delete store[k]
      for (const fn of listeners) fn()
    })

    vi.stubGlobal('browser', {
      storage: {
        sync: {
          get: vi.fn(async (keys?: string | string[]) => {
            if (!keys) return { ...store }
            const list = Array.isArray(keys) ? keys : [keys]
            const out: Record<string, unknown> = {}
            for (const key of list) {
              if (key in store) out[key] = store[key]
            }
            return out
          }),
          set: setMock,
          remove: removeMock,
        },
        onChanged: {
          addListener: vi.fn((fn: () => void) => listeners.push(fn)),
          removeListener: vi.fn((fn: () => void) => {
            listeners = listeners.filter((l) => l !== fn)
          }),
        },
      },
    })

    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    root.render(<IndexPage />)
    await flush()
  })

  afterEach(() => {
    root.unmount()
    container.remove()
    vi.restoreAllMocks()
  })

  it('shows placeholder 5 when unset, saves valid integers, ignores 0, and removes timeout when cleared', async () => {
    const input = container.querySelector<HTMLInputElement>('#timeout')
    expect(input).not.toBeNull()
    expect(input!.placeholder).toBe('5')
    expect(input!.value).toBe('')

    // Type valid integer "12"
    await userEvent.click(input!)
    await userEvent.type(input!, '12')
    await flush()
    expect(store.timeout).toBe(12)
    expect(input!.value).toBe('12')

    // Clear input -> should remove 'timeout' from storage.sync
    removeMock.mockClear()
    await userEvent.clear(input!)
    await flush()
    expect(removeMock).toHaveBeenCalledWith('timeout')
    expect('timeout' in store).toBe(false)
    expect(input!.value).toBe('')

    // Typing "0" should NOT persist 0 or NaN, and blur resets display
    setMock.mockClear()
    await userEvent.type(input!, '0')
    await flush()
    expect('timeout' in store).toBe(false)
    expect(setMock).not.toHaveBeenCalled()

    input!.blur()
    await flush()
    expect(input!.value).toBe('')
  })

  it('renders Settings identity, Translation Triggers card, Preferences card, and footer links', async () => {
    const heading = container.querySelector('h1')
    expect(heading?.textContent).toContain('Input Translator')
    expect(heading?.textContent).toContain('Settings')

    const triggersSection = container.querySelector(
      'section[aria-labelledby="triggers-heading"]',
    )
    expect(triggersSection).not.toBeNull()
    expect(triggersSection!.textContent).toContain('Translation Triggers')
    expect(triggersSection!.textContent).toContain('Triple-Space while typing')
    expect(triggersSection!.textContent).toContain('Keyboard Shortcut')
    expect(triggersSection!.textContent).toContain('Alt+T')
    expect(triggersSection!.textContent).toContain('Right-Click Context Menu')

    const prefsSection = container.querySelector(
      'section[aria-labelledby="prefs-heading"]',
    )
    expect(prefsSection).not.toBeNull()
    expect(prefsSection!.textContent).toContain('Translation Preferences')

    const tripleSpaceSwitch =
      triggersSection!.querySelector<HTMLButtonElement>('#triple-space')
    expect(tripleSpaceSwitch).not.toBeNull()
    await userEvent.click(tripleSpaceSwitch!)
    await flush()
    expect(store.enableTripleSpace).toBe(false)

    const footer = container.querySelector('footer')
    expect(footer?.textContent).toContain('Explore our other extensions')
  })

  it('displays active command shortcut and opens shortcut settings when available', async () => {
    const openShortcutSettings = vi.fn(async () => {})
    vi.stubGlobal('browser', {
      ...(globalThis as unknown as { browser: Record<string, unknown> }).browser,
      commands: {
        getAll: vi.fn(async () => [
          { name: 'translate', shortcut: 'Ctrl+Shift+Y' },
        ]),
        openShortcutSettings,
      },
      runtime: {
        getManifest: () => ({ version: '0.7.13' }),
      },
    })

    root.unmount()
    root = createRoot(container)
    root.render(<IndexPage />)
    await flush()

    expect(container.textContent).toContain('Ctrl+Shift+Y')
    expect(container.textContent).toContain('Input Translator v0.7.13')

    const shortcutsBtn = Array.from(container.querySelectorAll('button')).find(
      (btn) => btn.textContent?.includes('Shortcuts'),
    )
    expect(shortcutsBtn).toBeDefined()
    await userEvent.click(shortcutsBtn!)
    expect(openShortcutSettings).toHaveBeenCalledTimes(1)
  })
})
