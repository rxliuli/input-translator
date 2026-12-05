import type { InputLoader } from './loading'
import type { TranslateResult } from './messaging'
import {
  getActiveElement,
  getEditSelection,
  isInputElement,
} from './selection'
import { resolveTimeoutMs, type Settings } from './settings'
import { isSpaceKey } from './UniversalSpaceDetector'

export const FAILSAFE_TIMEOUT_BUFFER_MS = 2500

export interface TriggerTranslateOptions {
  /**
   * When triggered via triple-space, consecutive trailing space insertions
   * within this interval (ms) are tolerated instead of cancelling the
   * in-flight translation, and will be replaced together with the original
   * text when translation completes.
   */
  trailingSpaceTimeoutMs?: number
}

/**
 * Checks whether `after` equals `before` except for at most `maxAdded`
 * additional space characters (normalizing NBSP / CJK space variants that
 * contenteditable editors may swap when inserting consecutive spaces).
 */
export function isOnlyAllowedSpacesAdded(
  before: string,
  after: string,
  maxAdded: number,
): boolean {
  if (maxAdded <= 0) {
    return after === before
  }
  const a = before.replace(/[\u00A0\u3000]/g, ' ')
  const b = after.replace(/[\u00A0\u3000]/g, ' ')
  const added = b.length - a.length
  if (added < 0 || added > maxAdded) {
    return false
  }
  let i = 0
  let j = 0
  let skipped = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++
      j++
    } else if (b[j] === ' ' && skipped < added) {
      j++
      skipped++
    } else {
      return false
    }
  }
  while (j < b.length) {
    if (b[j] !== ' ' || skipped >= added) {
      return false
    }
    j++
    skipped++
  }
  return i === a.length && j === b.length
}

export interface TranslateControllerDeps {
  loader: Pick<InputLoader, 'show' | 'hide' | 'showNotice' | 'hideNotice'>
  getSettings: () => Promise<Settings>
  translateText: (payload: {
    text: string
    requestId: string
  }) => Promise<TranslateResult>
  cancelTranslate: (requestId: string) => Promise<void>
  isTopWindow?: () => boolean
  failsafeBufferMs?: number
  generateRequestId?: () => string
  onTranslationSuccess?: () => void | Promise<void>
}

export function createTranslateController(deps: TranslateControllerDeps) {
  const isTopWindow = deps.isTopWindow ?? (() => top === window)
  const failsafeBufferMs = deps.failsafeBufferMs ?? FAILSAFE_TIMEOUT_BUFFER_MS
  let fallbackCounter = 0
  const generateRequestId =
    deps.generateRequestId ??
    (() =>
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${++fallbackCounter}`)

  let activeRequestId: string | null = null
  let activeCancel: (() => void) | null = null

  function cancelActive() {
    activeCancel?.()
  }

  async function triggerTranslate(options?: TriggerTranslateOptions) {
    const activeElement = getActiveElement()
    if (activeElement instanceof HTMLIFrameElement) {
      console.debug('Active element is an iframe, skipping translation')
      return
    }
    if (!activeElement || !isInputElement(activeElement)) {
      if (!isTopWindow()) {
        console.debug(
          'Active element is not in the iframe, skipping translation',
        )
        return
      }
      console.log('No active element', location.href)
      deps.loader.showNotice(null, 'No active element')
      return
    }

    // Cancel any previous in-flight translation silently before starting a new one.
    if (activeCancel) {
      activeCancel()
    }

    const selection = getEditSelection(activeElement)
    const hasSelection = selection.hasSelection()
    const snapshotSelection = hasSelection ? selection.getSelection() : null
    const snapshotFullValue = selection.getInputValue()
    const textToTranslate = hasSelection ? snapshotSelection! : snapshotFullValue

    if (!textToTranslate?.trim()) {
      deps.loader.showNotice(activeElement, 'No text to translate')
      return
    }

    const requestId = generateRequestId()
    let cancelled = false
    let failsafeFired = false
    let failsafeTimer: ReturnType<typeof setTimeout> | undefined
    let wakeOnCancel: (() => void) | null = null
    const trailingSpaceWindowMs = options?.trailingSpaceTimeoutMs ?? 0
    let trailingSpaceActive = !hasSelection && trailingSpaceWindowMs > 0
    let lastTrailingSpaceTime = Date.now()
    let allowedTrailingSpaces = 0

    const isCurrent = () => activeRequestId === requestId && !cancelled

    const detachListeners = () => {
      activeElement.removeEventListener('beforeinput', onBeforeInput)
      document.removeEventListener('keydown', onKeyDown, true)
    }

    const cleanup = () => {
      if (failsafeTimer !== undefined) {
        clearTimeout(failsafeTimer)
        failsafeTimer = undefined
      }
      detachListeners()
      wakeOnCancel = null
      if (activeRequestId === requestId) {
        activeRequestId = null
        activeCancel = null
      }
    }

    const cancelSilently = () => {
      if (cancelled) return
      cancelled = true
      const wake = wakeOnCancel
      cleanup()
      deps.loader.hide()
      void deps.cancelTranslate(requestId).catch(() => {})
      wake?.()
    }

    const onBeforeInput = (e: InputEvent) => {
      const now = Date.now()
      if (
        trailingSpaceActive &&
        !e.isComposing &&
        e.inputType === 'insertText' &&
        isSpaceKey(e.data) &&
        !selection.hasSelection() &&
        now - lastTrailingSpaceTime <= trailingSpaceWindowMs
      ) {
        lastTrailingSpaceTime = now
        allowedTrailingSpaces++
        return
      }
      cancelSilently()
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'Shift' ||
        e.key === 'Alt' ||
        e.key === 'Control' ||
        e.key === 'Meta'
      ) {
        return
      }
      if (e.key === 'Escape' || e.key === 'Enter') {
        cancelSilently()
        return
      }
      if (
        e.key !== 'Unidentified' &&
        e.key !== 'Process' &&
        !isSpaceKey(e.key)
      ) {
        trailingSpaceActive = false
      }
    }

    activeRequestId = requestId
    activeCancel = cancelSilently

    // Show loader (clears any prior notice) and then attach cancellation listeners.
    deps.loader.show(activeElement)
    activeElement.addEventListener('beforeinput', onBeforeInput)
    document.addEventListener('keydown', onKeyDown, true)

    try {
      const settings = await deps.getSettings()
      if (!isCurrent()) {
        return
      }

      const failsafeMs = resolveTimeoutMs(settings.timeout) + failsafeBufferMs

      console.debug('Translating text:', JSON.stringify(textToTranslate))
      const translatePromise = deps.translateText({
        text: textToTranslate,
        requestId,
      })
      // Avoid unhandled rejection if failsafe or cancellation settles the race first.
      translatePromise.catch(() => {})

      const translation = await new Promise<TranslateResult>(
        (resolve, reject) => {
          let settled = false
          const finish = (fn: () => void) => {
            if (settled) return
            settled = true
            if (failsafeTimer !== undefined) {
              clearTimeout(failsafeTimer)
              failsafeTimer = undefined
            }
            wakeOnCancel = null
            fn()
          }

          wakeOnCancel = () => {
            finish(() =>
              resolve({ ok: false, error: 'Cancelled', reason: 'aborted' }),
            )
          }

          failsafeTimer = setTimeout(() => {
            failsafeFired = true
            finish(() =>
              resolve({
                ok: false,
                error: 'Translation timed out',
                reason: 'timeout',
              }),
            )
          }, failsafeMs)

          translatePromise.then(
            (res) => finish(() => resolve(res)),
            (err) => finish(() => reject(err)),
          )
        },
      )

      if (!isCurrent()) {
        return
      }

      if (
        failsafeFired ||
        (!translation.ok && translation.reason === 'timeout')
      ) {
        cleanup()
        deps.loader.hide()
        if (failsafeFired) {
          void deps.cancelTranslate(requestId).catch(() => {})
        }
        deps.loader.showNotice(activeElement, 'Translation timed out')
        return
      }

      if (!translation.ok && translation.reason === 'aborted') {
        cleanup()
        deps.loader.hide()
        return
      }

      if (!translation.ok) {
        cleanup()
        deps.loader.hide()
        deps.loader.showNotice(
          activeElement,
          translation.error || 'Failed to translate',
          3500,
        )
        return
      }

      // Stale write-back guard: ensure target is still connected and unchanged.
      if (!activeElement.isConnected) {
        cleanup()
        deps.loader.hide()
        return
      }
      if (
        !isOnlyAllowedSpacesAdded(
          snapshotFullValue,
          selection.getInputValue(),
          allowedTrailingSpaces,
        )
      ) {
        cleanup()
        deps.loader.hide()
        return
      }
      if (
        hasSelection &&
        (!selection.hasSelection() ||
          selection.getSelection() !== snapshotSelection)
      ) {
        cleanup()
        deps.loader.hide()
        return
      }

      // Detach cancel listeners and hide loader BEFORE write-back so synthetic
      // beforeinput events dispatched by replaceSelection/replaceInputValue do
      // not self-cancel or shift the loader.
      cleanup()
      deps.loader.hide()

      const translatedText = translation.text
      const result = hasSelection
        ? await selection.replaceSelection(translatedText)
        : await selection.replaceInputValue(translatedText)
      if (!result) {
        deps.loader.showNotice(activeElement, 'Failed to write')
      } else {
        void deps.onTranslationSuccess?.()
      }
    } catch (error) {
      if (!isCurrent()) {
        return
      }
      console.error('triggerTranslate failed:', error)
      cleanup()
      deps.loader.hide()
      deps.loader.showNotice(
        activeElement,
        'Translation failed — please try again',
      )
    } finally {
      if (activeRequestId === requestId) {
        cleanup()
        deps.loader.hide()
      }
    }
  }

  return {
    triggerTranslate,
    cancelActive,
    getActiveRequestId: () => activeRequestId,
  }
}
