import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { commands, userEvent } from 'vitest/browser'
import { InputLoader } from './loading'
import type { TranslateResult } from './messaging'
import type { Settings } from './settings'
import {
  createTranslateController,
  isOnlyAllowedSpacesAdded,
} from './translateController'
import { UniversalSpaceDetector } from './UniversalSpaceDetector'

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const flush = () => new Promise((r) => setTimeout(r, 20))

describe('createTranslateController', () => {
  let loader: InputLoader
  let input: HTMLInputElement
  let alertSpy: ReturnType<typeof vi.spyOn>

  beforeEach(async () => {
    loader = new InputLoader()
    alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {})
    input = document.createElement('input')
    input.type = 'text'
    input.style.position = 'fixed'
    input.style.left = '20px'
    input.style.top = '20px'
    document.body.append(input)
    await userEvent.fill(input, 'hello world')
  })

  afterEach(() => {
    loader.destroy()
    input.remove()
    vi.restoreAllMocks()
  })

  function makeController(overrides?: {
    settings?: Settings
    translateText?: (payload: {
      text: string
      requestId: string
    }) => Promise<TranslateResult>
    cancelTranslate?: (requestId: string) => Promise<void>
    isTopWindow?: () => boolean
    failsafeBufferMs?: number
    onTranslationSuccess?: () => void | Promise<void>
  }) {
    const cancelTranslate = vi.fn(
      overrides?.cancelTranslate ?? (async () => {}),
    )
    const translateText = vi.fn(
      overrides?.translateText ??
        (async () => ({ ok: true as const, text: '你好世界' })),
    )
    const onTranslationSuccess = vi.fn(
      overrides?.onTranslationSuccess ?? (() => {}),
    )
    let id = 0
    const controller = createTranslateController({
      loader,
      getSettings: async () => ({
        to: 'zh',
        engine: 'google',
        timeout: 5,
        ...overrides?.settings,
      }),
      translateText,
      cancelTranslate,
      isTopWindow: overrides?.isTopWindow,
      failsafeBufferMs: overrides?.failsafeBufferMs,
      generateRequestId: () => `req-${++id}`,
      onTranslationSuccess,
    })
    return { controller, translateText, cancelTranslate, onTranslationSuccess }
  }

  it('replaces input value on successful translation', async () => {
    const { controller, translateText, cancelTranslate } = makeController()

    await controller.triggerTranslate()

    expect(translateText).toHaveBeenCalledWith({
      text: 'hello world',
      requestId: 'req-1',
    })
    expect(cancelTranslate).not.toHaveBeenCalled()
    expect(input.value).toBe('你好世界')
    expect(loader.visible).toBe(false)
    expect(alertSpy).not.toHaveBeenCalled()
  })

  it('shows non-blocking notice on timeout without calling alert or clobbering text', async () => {
    const deferred = createDeferred<TranslateResult>()
    const { controller } = makeController({
      translateText: () => deferred.promise,
    })

    const run = controller.triggerTranslate()
    await flush()
    expect(loader.visible).toBe(true)

    deferred.resolve({
      ok: false,
      error: 'Translation timed out',
      reason: 'timeout',
    })
    await run

    expect(loader.visible).toBe(false)
    expect(alertSpy).not.toHaveBeenCalled()
    expect(input.value).toBe('hello world')
    const notice = document.querySelector<HTMLElement>('.input-loader-notice')
    expect(notice).not.toBeNull()
    expect(notice!.textContent).toBe('Translation timed out')
    expect(window.getComputedStyle(notice!).pointerEvents).toBe('none')
    expect(document.activeElement).toBe(input)
  })

  it('silently cancels on beforeinput typing and ignores late translation without clobbering new text', async () => {
    const deferred = createDeferred<TranslateResult>()
    const { controller, cancelTranslate } = makeController({
      translateText: () => deferred.promise,
    })

    const run = controller.triggerTranslate()
    await flush()
    expect(loader.visible).toBe(true)

    // User resumes typing while translation is pending
    await userEvent.type(input, '!')
    await run

    expect(cancelTranslate).toHaveBeenCalledWith('req-1')
    expect(loader.visible).toBe(false)
    expect(document.querySelector('.input-loader-notice')).toBeNull()
    expect(alertSpy).not.toHaveBeenCalled()
    expect(input.value).toBe('hello world!')

    // Late translation arrives — must be ignored
    deferred.resolve({ ok: true, text: '你好世界' })
    await flush()

    expect(input.value).toBe('hello world!')
    expect(alertSpy).not.toHaveBeenCalled()
  })

  it('silently cancels on beforeinput in contenteditable and preserves new text', async () => {
    const editable = document.createElement('div')
    editable.contentEditable = 'true'
    document.body.append(editable)
    await userEvent.fill(editable, 'hello chat')

    try {
      const deferred = createDeferred<TranslateResult>()
      const { controller, cancelTranslate } = makeController({
        translateText: () => deferred.promise,
      })

      const run = controller.triggerTranslate()
      await flush()
      expect(loader.visible).toBe(true)

      await userEvent.type(editable, ' more')
      await run

      expect(cancelTranslate).toHaveBeenCalledWith('req-1')
      expect(loader.visible).toBe(false)
      expect(document.querySelector('.input-loader-notice')).toBeNull()
      expect(alertSpy).not.toHaveBeenCalled()

      deferred.resolve({ ok: true, text: '你好聊天' })
      await flush()

      expect(editable.innerText).toBe('hello chat more')
    } finally {
      editable.remove()
    }
  })

  it('silently cancels on Escape keydown and ignores late response', async () => {
    const deferred = createDeferred<TranslateResult>()
    const { controller, cancelTranslate } = makeController({
      translateText: () => deferred.promise,
    })

    const run = controller.triggerTranslate()
    await flush()
    expect(loader.visible).toBe(true)

    await commands.keypress('Escape')
    await run

    expect(cancelTranslate).toHaveBeenCalledWith('req-1')
    expect(loader.visible).toBe(false)
    expect(document.querySelector('.input-loader-notice')).toBeNull()
    expect(alertSpy).not.toHaveBeenCalled()

    deferred.resolve({ ok: true, text: '你好世界' })
    await flush()
    expect(input.value).toBe('hello world')
  })

  it('silently cancels on Enter keydown and ignores late response', async () => {
    const deferred = createDeferred<TranslateResult>()
    const { controller, cancelTranslate } = makeController({
      translateText: () => deferred.promise,
    })

    const run = controller.triggerTranslate()
    await flush()
    expect(loader.visible).toBe(true)

    await commands.keypress('Enter')
    await run

    expect(cancelTranslate).toHaveBeenCalledWith('req-1')
    expect(loader.visible).toBe(false)
    expect(document.querySelector('.input-loader-notice')).toBeNull()
    expect(alertSpy).not.toHaveBeenCalled()

    deferred.resolve({ ok: true, text: '你好世界' })
    await flush()
    expect(input.value).toBe('hello world')
  })

  it('does not cancel on pure modifier keys or keyup (e.g. Alt+T release)', async () => {
    const deferred = createDeferred<TranslateResult>()
    const { controller, cancelTranslate } = makeController({
      translateText: () => deferred.promise,
    })

    const run = controller.triggerTranslate()
    await flush()
    expect(loader.visible).toBe(true)

    for (const mod of ['Shift', 'Alt', 'Control', 'Meta']) {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: mod, bubbles: true }),
      )
      document.dispatchEvent(
        new KeyboardEvent('keyup', { key: mod, bubbles: true }),
      )
    }
    document.dispatchEvent(
      new KeyboardEvent('keyup', { key: 't', bubbles: true }),
    )

    expect(cancelTranslate).not.toHaveBeenCalled()
    expect(loader.visible).toBe(true)

    deferred.resolve({ ok: true, text: '你好世界' })
    await run

    expect(input.value).toBe('你好世界')
    expect(cancelTranslate).not.toHaveBeenCalled()
  })

  it('skips write-back silently when target is disconnected or value changed programmatically', async () => {
    // Case 1: programmatic value change (e.g. SPA/Discord channel switch without beforeinput)
    const deferred1 = createDeferred<TranslateResult>()
    const { controller: controller1 } = makeController({
      translateText: () => deferred1.promise,
    })
    const run1 = controller1.triggerTranslate()
    await flush()
    input.value = 'draft in another channel'
    deferred1.resolve({ ok: true, text: '你好世界' })
    await run1

    expect(input.value).toBe('draft in another channel')
    expect(alertSpy).not.toHaveBeenCalled()

    // Case 2: target removed from DOM
    input.value = 'hello world'
    const deferred2 = createDeferred<TranslateResult>()
    const { controller: controller2 } = makeController({
      translateText: () => deferred2.promise,
    })
    const run2 = controller2.triggerTranslate()
    await flush()
    input.remove()
    deferred2.resolve({ ok: true, text: '你好世界' })
    await run2

    expect(input.value).toBe('hello world')
    expect(alertSpy).not.toHaveBeenCalled()
  })

  it('skips write-back silently when selection changed before response resolves', async () => {
    input.focus()
    input.setSelectionRange(0, 5) // "hello"
    const deferred = createDeferred<TranslateResult>()
    const { controller } = makeController({
      translateText: () => deferred.promise,
    })

    const run = controller.triggerTranslate()
    await flush()

    // Collapse selection before response arrives
    input.setSelectionRange(11, 11)
    deferred.resolve({ ok: true, text: '你好' })
    await run

    expect(input.value).toBe('hello world')
    expect(alertSpy).not.toHaveBeenCalled()
  })

  it('Triple-Space trigger on desktop does NOT self-cancel and writes back cleanly', async () => {
    const deferred = createDeferred<TranslateResult>()
    const { controller, translateText, cancelTranslate } = makeController({
      translateText: () => deferred.promise,
    })

    let triggerPromise: Promise<void> | null = null
    const detector = new UniversalSpaceDetector(() => {
      triggerPromise = controller.triggerTranslate({
        trailingSpaceTimeoutMs: detector.timeout,
      })
    })
    detector.enable()

    try {
      await userEvent.type(input, ' ')
      await userEvent.type(input, ' ')
      await userEvent.type(input, ' ')
      await flush()

      expect(triggerPromise).not.toBeNull()
      expect(translateText).toHaveBeenCalledTimes(1)
      expect(cancelTranslate).not.toHaveBeenCalled()
      expect(loader.visible).toBe(true)

      deferred.resolve({ ok: true, text: '你好世界' })
      await triggerPromise

      expect(input.value).toBe('你好世界')
      expect(cancelTranslate).not.toHaveBeenCalled()
      expect(alertSpy).not.toHaveBeenCalled()
    } finally {
      detector.disable()
    }
  })

  it('Triple-Space trigger on desktop ignores 4th+ consecutive spaces and replaces all of them on write-back', async () => {
    const deferred = createDeferred<TranslateResult>()
    const { controller, translateText, cancelTranslate } = makeController({
      translateText: () => deferred.promise,
    })

    let triggerPromise: Promise<void> | null = null
    const detector = new UniversalSpaceDetector(() => {
      triggerPromise = controller.triggerTranslate({
        trailingSpaceTimeoutMs: detector.timeout,
      })
    })
    detector.enable()

    try {
      await userEvent.type(input, ' ')
      await userEvent.type(input, ' ')
      await userEvent.type(input, ' ')
      await flush()
      expect(loader.visible).toBe(true)

      // Extra accidental consecutive spaces (4th, 5th, 6th) should enter the
      // input without cancelling or re-triggering translation
      await userEvent.type(input, ' ')
      await userEvent.type(input, ' ')
      await userEvent.type(input, ' ')
      await flush()

      expect(translateText).toHaveBeenCalledTimes(1)
      expect(cancelTranslate).not.toHaveBeenCalled()
      expect(loader.visible).toBe(true)
      expect(input.value).toBe('hello world      ')

      deferred.resolve({ ok: true, text: '你好世界' })
      await triggerPromise

      expect(input.value).toBe('你好世界')
      expect(cancelTranslate).not.toHaveBeenCalled()
      expect(alertSpy).not.toHaveBeenCalled()
    } finally {
      detector.disable()
    }
  })

  it('Triple-Space trigger on contenteditable ignores 4th+ consecutive spaces and replaces cleanly', async () => {
    const editable = document.createElement('div')
    editable.contentEditable = 'true'
    document.body.append(editable)
    await userEvent.fill(editable, 'hello chat')

    const deferred = createDeferred<TranslateResult>()
    const { controller, translateText, cancelTranslate } = makeController({
      translateText: () => deferred.promise,
    })

    let triggerPromise: Promise<void> | null = null
    const detector = new UniversalSpaceDetector(() => {
      triggerPromise = controller.triggerTranslate({
        trailingSpaceTimeoutMs: detector.timeout,
      })
    })
    detector.enable()

    try {
      await userEvent.type(editable, ' ')
      await userEvent.type(editable, ' ')
      await userEvent.type(editable, ' ')
      await flush()
      expect(loader.visible).toBe(true)

      await userEvent.type(editable, ' ')
      await userEvent.type(editable, ' ')
      await flush()

      expect(translateText).toHaveBeenCalledTimes(1)
      expect(cancelTranslate).not.toHaveBeenCalled()
      expect(loader.visible).toBe(true)

      deferred.resolve({ ok: true, text: '你好聊天' })
      await triggerPromise

      expect(editable.innerText).toBe('你好聊天')
      expect(cancelTranslate).not.toHaveBeenCalled()
    } finally {
      detector.disable()
      editable.remove()
    }
  })

  it('Triple-Space trigger on mobile does NOT self-cancel and ignores 4th+ consecutive spaces', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
    )
    const deferred = createDeferred<TranslateResult>()
    const { controller, translateText, cancelTranslate } = makeController({
      translateText: () => deferred.promise,
    })

    let triggerPromise: Promise<void> | null = null
    const detector = new UniversalSpaceDetector(() => {
      triggerPromise = controller.triggerTranslate({
        trailingSpaceTimeoutMs: detector.timeout,
      })
    })
    detector.enable()

    try {
      await userEvent.type(input, ' ')
      await userEvent.type(input, ' ')
      await userEvent.type(input, ' ')
      await flush()

      expect(triggerPromise).not.toBeNull()
      expect(translateText).toHaveBeenCalledTimes(1)
      expect(cancelTranslate).not.toHaveBeenCalled()
      expect(loader.visible).toBe(true)

      // 4th and 5th consecutive spaces on mobile should also be ignored
      await userEvent.type(input, ' ')
      await userEvent.type(input, ' ')
      await flush()

      expect(translateText).toHaveBeenCalledTimes(1)
      expect(cancelTranslate).not.toHaveBeenCalled()
      expect(loader.visible).toBe(true)
      expect(input.value).toBe('hello world     ')

      deferred.resolve({ ok: true, text: '你好世界' })
      await triggerPromise

      expect(input.value).toBe('你好世界')
      expect(cancelTranslate).not.toHaveBeenCalled()
      expect(alertSpy).not.toHaveBeenCalled()
    } finally {
      detector.disable()
    }
  })

  it('Triple-Space trigger still cancels on non-space typing, Escape, ArrowLeft+Space, or space after timeout', async () => {
    // Case 1: 4th space ignored, then typing a non-space character cancels
    const deferred1 = createDeferred<TranslateResult>()
    const { controller: c1, cancelTranslate: cancel1 } = makeController({
      translateText: () => deferred1.promise,
    })
    let run1: Promise<void> | null = null
    const detector1 = new UniversalSpaceDetector(() => {
      run1 = c1.triggerTranslate({ trailingSpaceTimeoutMs: detector1.timeout })
    })
    detector1.enable()
    try {
      await userEvent.type(input, ' ')
      await userEvent.type(input, ' ')
      await userEvent.type(input, ' ')
      await flush()
      await userEvent.type(input, ' ')
      expect(cancel1).not.toHaveBeenCalled()
      await userEvent.type(input, 'a')
      await run1
      expect(cancel1).toHaveBeenCalledWith('req-1')
      expect(loader.visible).toBe(false)
      expect(input.value).toBe('hello world    a')
    } finally {
      detector1.disable()
    }

    // Case 2: space after trailingSpaceTimeoutMs elapses cancels
    input.value = 'hello world'
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
    const deferred2 = createDeferred<TranslateResult>()
    const { controller: c2, cancelTranslate: cancel2 } = makeController({
      translateText: () => deferred2.promise,
    })
    const run2 = c2.triggerTranslate({ trailingSpaceTimeoutMs: 60 })
    await flush()
    await new Promise((r) => setTimeout(r, 90))
    await userEvent.type(input, ' ')
    await run2
    expect(cancel2).toHaveBeenCalledWith('req-1')
    expect(loader.visible).toBe(false)

    // Case 3: ArrowLeft breaks consecutive trailing space sequence so next space cancels
    input.value = 'hello world'
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
    const deferred3 = createDeferred<TranslateResult>()
    const { controller: c3, cancelTranslate: cancel3 } = makeController({
      translateText: () => deferred3.promise,
    })
    const run3 = c3.triggerTranslate({ trailingSpaceTimeoutMs: 500 })
    await flush()
    await commands.keypress('ArrowLeft')
    await userEvent.type(input, ' ')
    await run3
    expect(cancel3).toHaveBeenCalledWith('req-1')
    expect(loader.visible).toBe(false)

    // Case 4: non-triple-space trigger (e.g. Alt+T) still cancels immediately on space
    input.value = 'hello world'
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
    const deferred4 = createDeferred<TranslateResult>()
    const { controller: c4, cancelTranslate: cancel4 } = makeController({
      translateText: () => deferred4.promise,
    })
    const run4 = c4.triggerTranslate()
    await flush()
    await userEvent.type(input, ' ')
    await run4
    expect(cancel4).toHaveBeenCalledWith('req-1')
    expect(loader.visible).toBe(false)
  })

  it('stale write-back guard still blocks programmatic edits even after an ignored 4th space', async () => {
    const deferred = createDeferred<TranslateResult>()
    const { controller, cancelTranslate } = makeController({
      translateText: () => deferred.promise,
    })
    const run = controller.triggerTranslate({ trailingSpaceTimeoutMs: 500 })
    await flush()

    // 4th space allowed
    await userEvent.type(input, ' ')
    expect(cancelTranslate).not.toHaveBeenCalled()

    // Programmatic overwrite (e.g. SPA channel switch)
    input.value = 'another draft'
    deferred.resolve({ ok: true, text: '你好世界' })
    await run

    expect(input.value).toBe('another draft')
  })

  it('isOnlyAllowedSpacesAdded validates inserted space bounds and NBSP/CJK normalization', () => {
    expect(isOnlyAllowedSpacesAdded('hello   ', 'hello   ', 0)).toBe(true)
    expect(isOnlyAllowedSpacesAdded('hello   ', 'hello    ', 0)).toBe(false)
    expect(isOnlyAllowedSpacesAdded('hello   ', 'hello    ', 1)).toBe(true)
    expect(isOnlyAllowedSpacesAdded('hello   ', 'hello     ', 1)).toBe(false)
    expect(isOnlyAllowedSpacesAdded('hello   ', 'hello  ', 1)).toBe(false)
    expect(
      isOnlyAllowedSpacesAdded('hello  \u00A0', 'hello   \u00A0', 1),
    ).toBe(true)
    expect(isOnlyAllowedSpacesAdded('hello   world', 'hello    world', 1)).toBe(
      true,
    )
    expect(isOnlyAllowedSpacesAdded('hello   ', 'hello   !', 1)).toBe(false)
    expect(isOnlyAllowedSpacesAdded('hello   ', 'world    ', 1)).toBe(false)
  })

  it('recovers via content-side failsafe timer when background never responds', async () => {
    const neverSettled = createDeferred<TranslateResult>()
    const { controller, cancelTranslate } = makeController({
      settings: { timeout: 1 }, // resolveTimeoutMs(1) = 1000ms
      failsafeBufferMs: 50,
      translateText: () => neverSettled.promise,
    })

    await controller.triggerTranslate()

    expect(loader.visible).toBe(false)
    expect(cancelTranslate).toHaveBeenCalledWith('req-1')
    expect(alertSpy).not.toHaveBeenCalled()
    const notice = document.querySelector<HTMLElement>('.input-loader-notice')
    expect(notice).not.toBeNull()
    expect(notice!.textContent).toBe('Translation timed out')

    // Late resolution after failsafe must be ignored
    neverSettled.resolve({ ok: true, text: 'too late' })
    await flush()
    expect(input.value).toBe('hello world')
  })

  it('shows non-blocking error notice and hides loader on transport/SW error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { controller } = makeController({
      translateText: async () => {
        throw new Error('Receiving end does not exist')
      },
    })

    await controller.triggerTranslate()

    expect(loader.visible).toBe(false)
    expect(alertSpy).not.toHaveBeenCalled()
    const notice = document.querySelector<HTMLElement>('.input-loader-notice')
    expect(notice).not.toBeNull()
    expect(notice!.textContent).toBe('Translation failed — please try again')
    expect(input.value).toBe('hello world')
  })

  it('shows non-blocking notice (no alert) for reason: error responses including Failed to fetch and API errors', async () => {
    const showNoticeSpy = vi.spyOn(loader, 'showNotice')

    const { controller: apiErrorController } = makeController({
      translateText: async () => ({
        ok: false,
        error: 'Insufficient credits — top up at https://imp.rxliuli.com/buy',
        reason: 'error',
      }),
    })

    await apiErrorController.triggerTranslate()

    expect(loader.visible).toBe(false)
    expect(alertSpy).not.toHaveBeenCalled()
    expect(showNoticeSpy).toHaveBeenLastCalledWith(
      input,
      'Insufficient credits — top up at https://imp.rxliuli.com/buy',
      3500,
    )
    let notice = document.querySelector<HTMLElement>('.input-loader-notice')
    expect(notice).not.toBeNull()
    expect(notice!.textContent).toBe(
      'Insufficient credits — top up at https://imp.rxliuli.com/buy',
    )
    expect(window.getComputedStyle(notice!).pointerEvents).toBe('none')
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('hello world')

    // Failed to fetch error path
    const { controller: fetchErrorController } = makeController({
      translateText: async () => ({
        ok: false,
        error: 'Failed to fetch',
        reason: 'error',
      }),
    })

    await fetchErrorController.triggerTranslate()

    expect(loader.visible).toBe(false)
    expect(alertSpy).not.toHaveBeenCalled()
    expect(showNoticeSpy).toHaveBeenLastCalledWith(
      input,
      'Failed to fetch',
      3500,
    )
    notice = document.querySelector<HTMLElement>('.input-loader-notice')
    expect(notice).not.toBeNull()
    expect(notice!.textContent).toBe('Failed to fetch')

    // Empty error string falls back to 'Failed to translate'
    const { controller: fallbackErrorController } = makeController({
      translateText: async () => ({
        ok: false,
        error: '',
        reason: 'error',
      }),
    })

    await fallbackErrorController.triggerTranslate()

    expect(alertSpy).not.toHaveBeenCalled()
    expect(showNoticeSpy).toHaveBeenLastCalledWith(
      input,
      'Failed to translate',
      3500,
    )
    notice = document.querySelector<HTMLElement>('.input-loader-notice')
    expect(notice!.textContent).toBe('Failed to translate')
  })

  it('shows fixed non-blocking notice (no alert) when there is no active input element', async () => {
    input.blur()
    const showNoticeSpy = vi.spyOn(loader, 'showNotice')
    const { controller, translateText } = makeController({
      isTopWindow: () => true,
    })

    await controller.triggerTranslate()

    expect(translateText).not.toHaveBeenCalled()
    expect(loader.visible).toBe(false)
    expect(alertSpy).not.toHaveBeenCalled()
    expect(showNoticeSpy).toHaveBeenCalledWith(null, 'No active element')
    const notice = document.querySelector<HTMLElement>('.input-loader-notice')
    expect(notice).not.toBeNull()
    expect(notice!.textContent).toBe('No active element')
    expect(window.getComputedStyle(notice!).position).toBe('fixed')
    expect(window.getComputedStyle(notice!).pointerEvents).toBe('none')
  })

  it('shows non-blocking notice (no alert) when there is no text to translate', async () => {
    input.value = '   '
    input.focus()
    const showNoticeSpy = vi.spyOn(loader, 'showNotice')
    const { controller, translateText } = makeController()

    await controller.triggerTranslate()

    expect(translateText).not.toHaveBeenCalled()
    expect(loader.visible).toBe(false)
    expect(alertSpy).not.toHaveBeenCalled()
    expect(showNoticeSpy).toHaveBeenCalledWith(input, 'No text to translate')
    const notice = document.querySelector<HTMLElement>('.input-loader-notice')
    expect(notice).not.toBeNull()
    expect(notice!.textContent).toBe('No text to translate')
    expect(window.getComputedStyle(notice!).pointerEvents).toBe('none')
    expect(document.activeElement).toBe(input)
  })

  it('shows non-blocking notice (no alert) when writing translated text fails', async () => {
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
    vi.spyOn(input, 'select').mockImplementation(() => {})
    const showNoticeSpy = vi.spyOn(loader, 'showNotice')
    const { controller } = makeController()

    await controller.triggerTranslate()

    expect(loader.visible).toBe(false)
    expect(alertSpy).not.toHaveBeenCalled()
    expect(showNoticeSpy).toHaveBeenCalledWith(input, 'Failed to write')
    const notice = document.querySelector<HTMLElement>('.input-loader-notice')
    expect(notice).not.toBeNull()
    expect(notice!.textContent).toBe('Failed to write')
    expect(window.getComputedStyle(notice!).pointerEvents).toBe('none')
  })

  it('superseding request cancels the previous one and writes only the newer result', async () => {
    const first = createDeferred<TranslateResult>()
    const second = createDeferred<TranslateResult>()
    let call = 0
    const { controller, cancelTranslate } = makeController({
      translateText: () => (++call === 1 ? first.promise : second.promise),
    })

    const run1 = controller.triggerTranslate()
    await flush()
    const run2 = controller.triggerTranslate()
    await flush()

    expect(cancelTranslate).toHaveBeenCalledWith('req-1')

    first.resolve({ ok: true, text: 'STALE FIRST' })
    await run1
    expect(input.value).toBe('hello world')

    second.resolve({ ok: true, text: 'FRESH SECOND' })
    await run2
    expect(input.value).toBe('FRESH SECOND')
  })

  it('invokes onTranslationSuccess only when translated text is written back', async () => {
    const { controller, onTranslationSuccess } = makeController()
    await controller.triggerTranslate()
    expect(input.value).toBe('你好世界')
    expect(onTranslationSuccess).toHaveBeenCalledTimes(1)

    // Failed translation must not increment success count
    const failed = makeController({
      translateText: async () => ({
        ok: false,
        error: 'Network error',
        reason: 'error',
      }),
    })
    await failed.controller.triggerTranslate()
    expect(failed.onTranslationSuccess).not.toHaveBeenCalled()

    // Failed write-back must not increment success count
    input.value = 'hello world'
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
    vi.spyOn(input, 'select').mockImplementation(() => {})
    const writeFailed = makeController()
    await writeFailed.controller.triggerTranslate()
    expect(writeFailed.onTranslationSuccess).not.toHaveBeenCalled()
  })
})
