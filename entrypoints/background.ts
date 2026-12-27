import { checkConnection, exchangeCode, humanizeError } from '@rxliuli/imp-credits-sdk'
import { createBackgroundTranslateHandler } from '@/lib/backgroundTranslate'
import { messaging } from '@/lib/messaging'
import { google } from '../lib/translate/google'
import { getMergedSettings, setSyncSettings } from '@/lib/settings'
import { openai } from '@/lib/translate/openai'
import { microsoft } from '@/lib/translate/microsoft'
import { imp } from '@/lib/translate/imp'
import { IMP_API_BASE, IMP_ORIGIN } from '@/lib/imp'
import { langs, defaultPopularLanguages } from '@/lib/langs'
import { openOptionsPage } from '@/lib/openOptions'
import { reviewPrompt } from '@/lib/review'

const MENU_PREFIX = 'translate-lang-'
const MENU_MORE_PREFIX = 'translate-more-'
const MENU_PARENT_ID = 'input-translator'
const MENU_MORE_ID = 'translate-more'
const MAX_RECENT = 5

async function translate(tabId: number) {
  await messaging.sendMessage('triggerTranslate', undefined, tabId)
}

function getTopLanguages(
  currentLang: string,
  recentLanguages: string[],
): string[] {
  const browserLang = navigator.language.toLowerCase().split('-')[0]
  const result = [currentLang]
  for (const lang of recentLanguages) {
    if (result.length >= MAX_RECENT) break
    if (!result.includes(lang)) result.push(lang)
  }
  for (const lang of defaultPopularLanguages) {
    if (result.length >= MAX_RECENT) break
    if (!result.includes(lang) && lang !== browserLang) result.push(lang)
  }
  return result
}

async function buildContextMenu() {
  if (!browser.contextMenus) return
  await browser.contextMenus.removeAll()

  const settings = await getMergedSettings()
  const currentLang = settings.to || 'en'
  const recentLanguages = settings.recentLanguages || []
  const topLangs = getTopLanguages(currentLang, recentLanguages)

  browser.contextMenus.create({
    id: MENU_PARENT_ID,
    title: 'Input Translator',
    contexts: ['editable'],
  })

  for (const code of topLangs) {
    const label = langs[code] || code
    const isCurrent = code === currentLang
    browser.contextMenus.create({
      id: MENU_PREFIX + code,
      parentId: MENU_PARENT_ID,
      title: isCurrent ? `✓ ${label}` : `    ${label}`,
      contexts: ['editable'],
    })
  }

  browser.contextMenus.create({
    id: 'separator',
    parentId: MENU_PARENT_ID,
    type: 'separator',
    contexts: ['editable'],
  })

  browser.contextMenus.create({
    id: MENU_MORE_ID,
    parentId: MENU_PARENT_ID,
    title: 'More',
    contexts: ['editable'],
  })

  const topSet = new Set(topLangs)
  for (const [code, label] of Object.entries(langs)) {
    if (topSet.has(code)) continue
    browser.contextMenus.create({
      id: MENU_MORE_PREFIX + code,
      parentId: MENU_MORE_ID,
      title: label,
      contexts: ['editable'],
    })
  }
}

async function updateRecentLanguages(langCode: string) {
  const settings = await getMergedSettings()
  const recent = settings.recentLanguages || []
  const updated = [langCode, ...recent.filter((l) => l !== langCode)].slice(
    0,
    10,
  )
  await setSyncSettings({ recentLanguages: updated })
}

// The chrome-ai engine was removed in 0.6.0; users who had selected it fall
// back to the default engine.
async function migrateSettings() {
  const stored = await browser.storage.sync.get<{ engine?: string }>([
    'engine',
  ])
  const removals = ['chromeAiSourceLanguage']
  if (stored.engine === 'chrome-ai') {
    removals.push('engine')
  }
  await browser.storage.sync.remove(removals)
}

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(() => {
    void reviewPrompt.ensureInstalled()
    migrateSettings()
    buildContextMenu()
  })

  browser.runtime.onStartup.addListener(() => {
    buildContextMenu()
  })

  browser.storage.onChanged.addListener((changes, areaName) => {
    if (
      areaName === 'sync' &&
      ('to' in changes || 'recentLanguages' in changes)
    ) {
      buildContextMenu()
    }
  })

  const translateHandler = createBackgroundTranslateHandler({
    getMergedSettings,
    getTranslator: (engine) =>
      engine === 'openai'
        ? openai
        : engine === 'imp'
          ? imp
          : engine === 'google'
            ? google
            : microsoft,
    updateRecentLanguages,
  })

  messaging.onMessage('translateText', (ev) =>
    translateHandler.translateText(ev.data),
  )

  messaging.onMessage('cancelTranslate', (ev) => {
    translateHandler.cancelTranslate(ev.data)
  })

  // Exchanges the one-time code the imp-connect content script read off the
  // success page's meta tag for a persistent Imp Credits API key. Only the
  // api key is persisted; the service origin/API base are constants
  // (lib/imp.ts) and the model is server-authoritative, so neither baseUrl
  // nor model is stored.
  messaging.onMessage('impConnect', async (message) => {
    const code = message.data
    try {
      // The SDK exchanges the one-time code for { apiKey, baseUrl, model };
      // only the api key is persisted (base/model are derived from IMP_ORIGIN).
      const { apiKey } = await exchangeCode({ code, origin: IMP_ORIGIN })
      await setSyncSettings({ engine: 'imp', imp: { apiKey } })
      return { ok: true }
    } catch (err) {
      console.error(
        'impConnect',
        err instanceof Error ? err.message : err,
      )
      // Humanize in `imp` mode so a 400 (invalid/already-used code) and a
      // network error both become something the banner can say.
      return { ok: false, error: humanizeError(err, 'imp') }
    }
  })

  // Zero-cost status check for the options page: the stored Imp key is valid
  // iff GET {baseUrl}/me accepts it. The session cookie is excluded via
  // credentials: 'omit' — the check must reflect the KEY only, and /me
  // accepts session-OR-key, so a logged-in user's cookie would otherwise
  // make a revoked key still return 200 while real requests 401.
  messaging.onMessage('checkConnection', async () => {
    const settings = await getMergedSettings()
    const apiKey = settings.imp?.apiKey
    if (settings.engine !== 'imp' || !apiKey) {
      return { ok: false as const, error: 'not connected' }
    }
    try {
      // The SDK GETs {baseUrl}/me with credentials:'omit' — the status check
      // must reflect the KEY only, not a logged-in session cookie (which
      // would make a revoked key still return 200).
      return await checkConnection({ baseUrl: IMP_API_BASE, apiKey })
    } catch (err) {
      console.error(
        'checkConnection',
        err instanceof Error ? err.message : err,
      )
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : 'network error',
      }
    }
  })

  // browser.contextMenus and browser.commands are unavailable on Firefox Android
  browser.contextMenus?.onClicked.addListener(async (info, tab) => {
    if (!tab?.id) return

    let langCode: string | null = null

    if (
      typeof info.menuItemId === 'string' &&
      info.menuItemId.startsWith(MENU_PREFIX)
    ) {
      langCode = info.menuItemId.slice(MENU_PREFIX.length)
    } else if (
      typeof info.menuItemId === 'string' &&
      info.menuItemId.startsWith(MENU_MORE_PREFIX)
    ) {
      langCode = info.menuItemId.slice(MENU_MORE_PREFIX.length)
    }

    if (!langCode) return

    const settings = await getMergedSettings()
    if (langCode !== settings.to) {
      await setSyncSettings({ to: langCode })
      await updateRecentLanguages(langCode)
    }

    await translate(tab.id)
  })

  browser.commands?.onCommand.addListener(async (command, tab) => {
    if (command === 'translate') {
      await translate(tab!.id!)
    }
  })

  browser.action.onClicked.addListener(async (tab) => {
    await openOptionsPage(
      {
        getOptionsUrl: () => browser.runtime.getURL('/options.html'),
        queryTabs: (queryInfo) => browser.tabs.query(queryInfo),
        updateTab: (tabId, props) => browser.tabs.update(tabId, props),
        createTab: (props) => browser.tabs.create(props),
        focusWindow: browser.windows?.update
          ? (windowId) => browser.windows.update(windowId, { focused: true })
          : undefined,
      },
      tab?.windowId,
    )
  })
})
