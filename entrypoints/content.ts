import { InputLoader } from '@/lib/loading'
import { messaging } from '@/lib/messaging'
import { recordTranslationSuccess } from '@/lib/review'
import { getSelect, writeClipboard } from '@/lib/selection'
import { getMergedSettings } from '@/lib/settings'
import { createTranslateController } from '@/lib/translateController'
import { UniversalSpaceDetector } from '@/lib/UniversalSpaceDetector'

export default defineContentScript({
  matches: ['<all_urls>'],
  allFrames: true,
  main: async () => {
    const loader = new InputLoader()
    const controller = createTranslateController({
      loader,
      getSettings: getMergedSettings,
      translateText: async (payload) =>
        await messaging.sendMessage('translateText', payload),
      cancelTranslate: async (requestId) => {
        await messaging.sendMessage('cancelTranslate', requestId)
      },
      onTranslationSuccess: () => recordTranslationSuccess(),
    })

    messaging.onMessage('getSelect', getSelect)
    messaging.onMessage('writeClipboard', (ev) => writeClipboard(ev.data))
    messaging.onMessage('triggerTranslate', () => controller.triggerTranslate())

    const spaceDetector = new UniversalSpaceDetector(() => {
      void controller.triggerTranslate({
        trailingSpaceTimeoutMs: spaceDetector.timeout,
      })
    })

    const settings = await getMergedSettings()
    if (settings.enableTripleSpace !== false) {
      spaceDetector.enable()
    }

    browser.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'sync' && 'enableTripleSpace' in changes) {
        if (changes.enableTripleSpace.newValue !== false) {
          spaceDetector.enable()
        } else {
          spaceDetector.disable()
        }
      }
    })
  },
})
