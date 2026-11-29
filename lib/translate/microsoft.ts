import type { TranslationResult, Translator } from './types'

// Microsoft retired the legacy Edge translation pipeline
// (edge.microsoft.com/translate/auth) on 2026-07-30, so this now goes through
// the Bing web translator: scrape a session from the translator page, then
// call ttranslatev3. The token is valid for one hour.
interface BingSession {
  ig: string
  iid: string
  key: number
  token: string
  expires: number
}

const BING_SESSION_TIMEOUT_MS = 15_000

let sessionCache: BingSession | null = null
let sessionInflight: Promise<BingSession> | null = null

function createAbortError(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) return signal.reason
  return new DOMException(
    typeof signal.reason === 'string'
      ? signal.reason
      : 'The operation was aborted.',
    'AbortError',
  )
}

function raceWithSignal<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) {
    promise.catch(() => {})
    return Promise.reject(createAbortError(signal))
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(createAbortError(signal))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (err) => {
        signal.removeEventListener('abort', onAbort)
        reject(err)
      },
    )
  })
}

async function getBingSession(signal?: AbortSignal): Promise<BingSession> {
  if (signal?.aborted) {
    throw createAbortError(signal)
  }
  if (sessionCache && Date.now() < sessionCache.expires) {
    return sessionCache
  }
  if (!sessionInflight) {
    sessionInflight = (async () => {
      const sessionController = new AbortController()
      const timer = setTimeout(
        () => sessionController.abort(),
        BING_SESSION_TIMEOUT_MS,
      )
      try {
        const resp = await fetch('https://www.bing.com/translator', {
          signal: sessionController.signal,
        })
        if (!resp.ok) throw new Error(`Bing session failed: ${resp.status}`)
        const html = await resp.text()
        const ig = /IG:"([^"]+)"/.exec(html)?.[1]
        const iid = /data-iid="([^"]+)"/.exec(html)?.[1] ?? 'translator.5023'
        const helper = /params_AbusePreventionHelper\s*=\s*(\[[^\]]+\])/.exec(
          html,
        )?.[1]
        if (!ig || !helper) {
          throw new Error('Bing session failed: page layout changed')
        }
        const [key, token, duration] = JSON.parse(helper) as [
          number,
          string,
          number,
        ]
        const session: BingSession = {
          ig,
          iid,
          key,
          token,
          expires: Date.now() + Math.min(duration || 3600000, 3600000) - 60000,
        }
        sessionCache = session
        return session
      } finally {
        clearTimeout(timer)
        sessionInflight = null
      }
    })()
  }
  return raceWithSignal(sessionInflight, signal)
}

// The extension uses Google-style language codes; map the ones Bing names
// differently. Codes Bing doesn't support at all fail the request and are
// handled by the caller's fallback.
const BING_LANG_MAP: Record<string, string> = {
  zh: 'zh-Hans',
  'zh-cn': 'zh-Hans',
  'zh-tw': 'zh-Hant',
  tl: 'fil',
  iw: 'he',
  no: 'nb',
  sr: 'sr-Cyrl',
  mn: 'mn-Cyrl',
  hmn: 'mww',
  ku: 'kmr',
}

async function translateOne(
  text: string,
  to: string,
  retried = false,
  signal?: AbortSignal,
): Promise<{ text: string; detected?: string }> {
  if (signal?.aborted) {
    throw createAbortError(signal)
  }
  const s = await getBingSession(signal)
  if (signal?.aborted) {
    throw createAbortError(signal)
  }
  const resp = await fetch(
    `https://www.bing.com/ttranslatev3?isVertical=1&IG=${s.ig}&IID=${s.iid}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        fromLang: 'auto-detect',
        to,
        text,
        token: s.token,
        key: String(s.key),
      }),
      signal,
    },
  )
  if (!resp.ok) {
    if (signal?.aborted) {
      throw createAbortError(signal)
    }
    sessionCache = null
    if (!retried) return translateOne(text, to, true, signal)
    throw new Error(`Microsoft translate failed: ${resp.status}`)
  }
  const data = await resp.json()
  const first = Array.isArray(data) ? data[0] : null
  if (!first?.translations?.[0]?.text) {
    if (signal?.aborted) {
      throw createAbortError(signal)
    }
    // An expired token or a captcha challenge comes back as an object
    // (e.g. {"statusCode":400}) instead of the translations array.
    sessionCache = null
    if (!retried) return translateOne(text, to, true, signal)
    throw new Error(
      `Microsoft translate failed: ${JSON.stringify(data).slice(0, 200)}`,
    )
  }
  return {
    text: first.translations[0].text,
    detected: first.detectedLanguage?.language,
  }
}

export async function translateMicrosoft(
  texts: string[],
  targetLang: string,
  signal?: AbortSignal,
): Promise<TranslationResult> {
  const to = BING_LANG_MAP[targetLang] ?? targetLang
  const results = await Promise.all(
    texts.map((t) => translateOne(t, to, false, signal)),
  )
  return {
    texts: results.map((r) => r.text),
    detectedLang: results[0]?.detected,
  }
}

export const microsoft: Translator = {
  name: 'microsoft',
  async translate(text, options) {
    const [translated] = (
      await translateMicrosoft([text], options.to, options.signal)
    ).texts
    if (translated === undefined) {
      throw new Error('Microsoft translate returned no result')
    }
    return translated
  },
}
