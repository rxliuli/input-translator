import { createReviewPrompt } from '@extport/sdk/review'

export const FEEDBACK_URL = 'https://discord.gg/gFhKUthc88'

export const reviewPrompt = createReviewPrompt({
  urls: {
    chrome:
      'https://chromewebstore.google.com/detail/namibphobdcighbjjojlhcflpnhobjeo/reviews',
    edge: 'https://microsoftedge.microsoft.com/addons/detail/goellcedmbnelaoihnjabagfdajllejl',
    firefox:
      'https://addons.mozilla.org/en-US/firefox/addon/input-translator/reviews/',
    safari: 'https://apps.apple.com/app/id6749811908?action=write-review',
  },
})
