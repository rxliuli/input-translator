import type { OptionalKeysOf } from 'type-fest'

export const DEFAULT_TIMEOUT_SECONDS = 5
export const MIN_TIMEOUT_SECONDS = 1
export const MAX_TIMEOUT_SECONDS = 60

export function resolveTimeoutMs(timeout?: number): number {
  if (timeout === undefined || !Number.isFinite(timeout) || timeout <= 0) {
    return DEFAULT_TIMEOUT_SECONDS * 1000
  }
  const clamped = Math.min(
    MAX_TIMEOUT_SECONDS,
    Math.max(MIN_TIMEOUT_SECONDS, timeout),
  )
  return Math.round(clamped * 1000)
}

export interface Settings {
  to?: string
  engine?: 'google' | 'microsoft' | 'openai' | 'imp'
  enableTripleSpace?: boolean
  timeout?: number

  apiKey?: string
  model?: string
  baseUrl?: string
  prompt?: string

  // Imp Credits connection, filled in automatically by the connect flow.
  // Only the api key is persisted — the service's origin and API base are
  // constants (lib/imp.ts), and the model is server-authoritative so it is
  // never stored (lib/translate/imp.ts never sends one).
  imp?: {
    apiKey: string
  }

  recentLanguages?: string[]
}

const Prompt = `
You are a professional {to} native translator who fluently translates text into {to}. Follow these rules:
1. Output only the translated content, without explanations or additional content (such as "Here is the translation:" or "Translation as follows:")
2. If the text contains HTML tags, maintain correct tag placement after translation and ensure the translation flows naturally
3. For content that should not be translated (such as proper nouns, code, etc.), keep the original text

Translate to {to} (output translation only):
`.trim()

export function getDefaultSettings(): Pick<Settings, OptionalKeysOf<Settings>> {
  return {
    to: 'en',
    engine: 'google',
    enableTripleSpace: true,
    timeout: DEFAULT_TIMEOUT_SECONDS,
    baseUrl: 'https://api.openai.com/v1',
    prompt: Prompt,
    model: 'gpt-4.1-mini',
  }
}

export async function getSettings(): Promise<Settings> {
  return {
    ...(await browser.storage.sync.get<Settings>([
      'to',
      'engine',
      'enableTripleSpace',
      'timeout',
      'baseUrl',
      'prompt',
      'model',
      'apiKey',
      'imp',
      'recentLanguages',
    ])),
  }
}

export async function getMergedSettings(): Promise<Settings> {
  return Object.freeze({ ...getDefaultSettings(), ...(await getSettings()) })
}

export async function setSyncSettings(settings: Settings) {
  const shouldRemoveTimeout =
    'timeout' in settings && settings.timeout === undefined
  const definedEntries = Object.entries(settings).filter(
    ([, value]) => value !== undefined,
  )
  if (definedEntries.length > 0) {
    await browser.storage.sync.set(Object.fromEntries(definedEntries))
  }
  if (shouldRemoveTimeout) {
    await browser.storage.sync.remove('timeout')
  }
}
