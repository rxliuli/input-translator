import type { TranslateResult } from './messaging'
import { resolveTimeoutMs, type Settings } from './settings'
import { humanizeImpError } from './translate/imp'
import type { Translator } from './translate/types'

export interface ActiveTranslation {
  controller: AbortController
  timedOut: boolean
  cancelled: boolean
}

export interface BackgroundTranslateDeps {
  getMergedSettings: () => Promise<Settings>
  getTranslator: (engine: Settings['engine']) => Translator
  updateRecentLanguages: (langCode: string) => Promise<void>
}

export function createBackgroundTranslateHandler(
  deps: BackgroundTranslateDeps,
) {
  const activeTranslations = new Map<string, ActiveTranslation>()

  function cancelTranslate(requestId: string) {
    const entry = activeTranslations.get(requestId)
    if (!entry) return
    entry.cancelled = true
    entry.controller.abort()
    activeTranslations.delete(requestId)
  }

  async function translateText(payload: {
    text: string
    requestId: string
  }): Promise<TranslateResult> {
    const { text, requestId } = payload

    const previous = activeTranslations.get(requestId)
    if (previous) {
      previous.cancelled = true
      previous.controller.abort()
      activeTranslations.delete(requestId)
    }

    const entry: ActiveTranslation = {
      controller: new AbortController(),
      timedOut: false,
      cancelled: false,
    }
    activeTranslations.set(requestId, entry)

    let timer: ReturnType<typeof setTimeout> | undefined
    let engine: Settings['engine']

    try {
      const settings = await deps.getMergedSettings()
      engine = settings.engine

      if (entry.cancelled) {
        return { ok: false, error: 'Cancelled', reason: 'aborted' }
      }

      const timeoutMs = resolveTimeoutMs(settings.timeout)
      timer = setTimeout(() => {
        if (entry.cancelled) return
        entry.timedOut = true
        entry.controller.abort()
      }, timeoutMs)

      const client = deps.getTranslator(settings.engine)
      const translated = await client.translate(text, {
        to: settings.to!,
        signal: entry.controller.signal,
      })

      if (entry.cancelled) {
        return { ok: false, error: 'Cancelled', reason: 'aborted' }
      }
      if (entry.timedOut) {
        return { ok: false, error: 'Translation timed out', reason: 'timeout' }
      }

      await deps.updateRecentLanguages(settings.to!)
      return { ok: true, text: translated }
    } catch (error) {
      if (entry.cancelled) {
        return { ok: false, error: 'Cancelled', reason: 'aborted' }
      }
      if (entry.timedOut) {
        return { ok: false, error: 'Translation timed out', reason: 'timeout' }
      }
      console.error('translateText', error)
      return {
        ok: false,
        error:
          engine === 'imp'
            ? humanizeImpError(error)
            : error instanceof Error
              ? error.message
              : 'Failed to translate',
        reason: 'error',
      }
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer)
      }
      if (activeTranslations.get(requestId) === entry) {
        activeTranslations.delete(requestId)
      }
    }
  }

  return {
    activeTranslations,
    translateText,
    cancelTranslate,
  }
}
