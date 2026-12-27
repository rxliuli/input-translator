import { describe, expect, it, vi } from 'vitest'
import { openOptionsPage, type OpenOptionsDeps, type OptionsTabLike } from './openOptions'

const OPTIONS_URL = 'chrome-extension://test-id/options.html'

function createDeps(overrides?: Partial<OpenOptionsDeps>) {
  const deps: OpenOptionsDeps = {
    getOptionsUrl: vi.fn(() => OPTIONS_URL),
    queryTabs: vi.fn(async () => []),
    updateTab: vi.fn(async () => ({})),
    createTab: vi.fn(async () => ({})),
    focusWindow: vi.fn(async () => ({})),
    ...overrides,
  }
  return deps
}

describe('openOptionsPage', () => {
  it('opens a new tab when no options tab is currently open', async () => {
    const deps = createDeps({
      queryTabs: vi.fn(async () => []),
    })

    await openOptionsPage(deps)

    expect(deps.queryTabs).toHaveBeenCalledWith({ url: OPTIONS_URL })
    expect(deps.createTab).toHaveBeenCalledWith({ url: OPTIONS_URL })
    expect(deps.updateTab).not.toHaveBeenCalled()
    expect(deps.focusWindow).not.toHaveBeenCalled()
  })

  it('activates the existing options tab and focuses its window instead of creating a duplicate', async () => {
    const existing: OptionsTabLike = { id: 42, windowId: 7 }
    const deps = createDeps({
      queryTabs: vi.fn(async () => [existing]),
    })

    await openOptionsPage(deps, 99)

    expect(deps.updateTab).toHaveBeenCalledWith(42, { active: true })
    expect(deps.focusWindow).toHaveBeenCalledWith(7)
    expect(deps.createTab).not.toHaveBeenCalled()
  })

  it('prefers an existing options tab in the current window when multiple are open', async () => {
    const deps = createDeps({
      queryTabs: vi.fn(async () => [
        { id: 10, windowId: 1 },
        { id: 20, windowId: 2 },
      ]),
    })

    await openOptionsPage(deps, 2)

    expect(deps.updateTab).toHaveBeenCalledWith(20, { active: true })
    expect(deps.focusWindow).toHaveBeenCalledWith(2)
    expect(deps.createTab).not.toHaveBeenCalled()
  })

  it('still succeeds when focusWindow is unavailable (e.g. mobile browsers)', async () => {
    const deps = createDeps({
      queryTabs: vi.fn(async () => [{ id: 12, windowId: 3 }]),
      focusWindow: undefined,
    })

    await openOptionsPage(deps)

    expect(deps.updateTab).toHaveBeenCalledWith(12, { active: true })
    expect(deps.createTab).not.toHaveBeenCalled()
  })

  it('ignores focusWindow failures without spawning a duplicate tab', async () => {
    const deps = createDeps({
      queryTabs: vi.fn(async () => [{ id: 12, windowId: 3 }]),
      focusWindow: vi.fn(async () => {
        throw new Error('windows.update unsupported')
      }),
    })

    await openOptionsPage(deps)

    expect(deps.updateTab).toHaveBeenCalledWith(12, { active: true })
    expect(deps.createTab).not.toHaveBeenCalled()
  })

  it('skips focusWindow when existing tab has WINDOW_ID_NONE (-1)', async () => {
    const deps = createDeps({
      queryTabs: vi.fn(async () => [{ id: 12, windowId: -1 }]),
    })

    await openOptionsPage(deps)

    expect(deps.updateTab).toHaveBeenCalledWith(12, { active: true })
    expect(deps.focusWindow).not.toHaveBeenCalled()
    expect(deps.createTab).not.toHaveBeenCalled()
  })

  it('falls back to creating a new tab if queryTabs throws', async () => {
    const deps = createDeps({
      queryTabs: vi.fn(async () => {
        throw new Error('query failed')
      }),
    })

    await openOptionsPage(deps)

    expect(deps.createTab).toHaveBeenCalledWith({ url: OPTIONS_URL })
    expect(deps.updateTab).not.toHaveBeenCalled()
  })

  it('falls back to creating a new tab if updateTab throws (tab closed mid-flight)', async () => {
    const deps = createDeps({
      queryTabs: vi.fn(async () => [{ id: 42, windowId: 7 }]),
      updateTab: vi.fn(async () => {
        throw new Error('No tab with id: 42')
      }),
    })

    await openOptionsPage(deps)

    expect(deps.updateTab).toHaveBeenCalledWith(42, { active: true })
    expect(deps.createTab).toHaveBeenCalledWith({ url: OPTIONS_URL })
  })
})
