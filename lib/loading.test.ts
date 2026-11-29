import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { InputLoader } from './loading'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('InputLoader notice and loader', () => {
  let loader: InputLoader
  let input: HTMLInputElement

  beforeEach(() => {
    input = document.createElement('input')
    input.type = 'text'
    input.value = 'hello world'
    input.style.position = 'fixed'
    input.style.left = '40px'
    input.style.top = '40px'
    input.style.width = '200px'
    document.body.append(input)
    input.focus()
    loader = new InputLoader()
  })

  afterEach(() => {
    loader.destroy()
    input.remove()
  })

  it('shows a visible non-blocking notice with pointer-events: none without stealing focus', () => {
    expect(document.activeElement).toBe(input)

    loader.showNotice(input, 'Translation timed out', 5000)

    const notice = document.querySelector<HTMLElement>('.input-loader-notice')
    expect(notice).not.toBeNull()
    expect(notice!.textContent).toBe('Translation timed out')
    expect(notice!.getAttribute('role')).toBe('status')
    expect(window.getComputedStyle(notice!).pointerEvents).toBe('none')
    expect(notice!.getBoundingClientRect().width).toBeGreaterThan(0)
    expect(notice!.getBoundingClientRect().height).toBeGreaterThan(0)
    expect(document.activeElement).toBe(input)
    expect(loader.noticeVisible).toBe(true)
  })

  it('auto-dismisses the notice after durationMs', async () => {
    loader.showNotice(input, 'Translation timed out', 80)
    expect(document.querySelector('.input-loader-notice')).not.toBeNull()

    await sleep(150)

    expect(document.querySelector('.input-loader-notice')).toBeNull()
    expect(loader.noticeVisible).toBe(false)
  })

  it('clears the notice immediately on hideNotice() and when show() is called', () => {
    loader.showNotice(input, 'Translation timed out', 5000)
    expect(document.querySelector('.input-loader-notice')).not.toBeNull()

    loader.hideNotice()
    expect(document.querySelector('.input-loader-notice')).toBeNull()
    expect(loader.noticeVisible).toBe(false)

    loader.showNotice(input, 'Translation timed out', 5000)
    expect(document.querySelector('.input-loader-notice')).not.toBeNull()

    loader.show(input)
    expect(document.querySelector('.input-loader-notice')).toBeNull()
    expect(loader.noticeVisible).toBe(false)
    expect(loader.visible).toBe(true)
    expect(document.querySelectorAll('.input-loader-dot')).toHaveLength(3)
  })

  it('does not steal focus on contenteditable elements', () => {
    const editable = document.createElement('div')
    editable.contentEditable = 'true'
    editable.textContent = 'hello discord'
    document.body.append(editable)
    editable.focus()

    try {
      loader.showNotice(editable, 'Translation timed out', 5000)
      const notice = document.querySelector<HTMLElement>('.input-loader-notice')
      expect(notice).not.toBeNull()
      expect(window.getComputedStyle(notice!).pointerEvents).toBe('none')
      expect(document.activeElement).toBe(editable)
    } finally {
      editable.remove()
    }
  })

  it('shows a fixed top-center viewport notice when element is null or disconnected', async () => {
    input.blur()
    const beforeActive = document.activeElement

    loader.showNotice(null, 'No active element', 80)

    const notice = document.querySelector<HTMLElement>('.input-loader-notice')
    expect(notice).not.toBeNull()
    expect(notice!.textContent).toBe('No active element')
    expect(notice!.getAttribute('role')).toBe('status')
    expect(notice!.getAttribute('aria-live')).toBe('polite')

    const style = window.getComputedStyle(notice!)
    expect(style.position).toBe('fixed')
    expect(style.pointerEvents).toBe('none')
    expect(document.activeElement).toBe(beforeActive)
    expect(loader.noticeVisible).toBe(true)

    const rect = notice!.getBoundingClientRect()
    const viewportWidth =
      document.documentElement.clientWidth || window.innerWidth
    expect(rect.width).toBeGreaterThan(0)
    expect(rect.height).toBeGreaterThan(0)
    expect(Math.round(rect.top)).toBe(16)
    expect(Math.abs(rect.left + rect.width / 2 - viewportWidth / 2)).toBeLessThanOrEqual(2)

    await sleep(150)
    expect(document.querySelector('.input-loader-notice')).toBeNull()
    expect(loader.noticeVisible).toBe(false)

    // Disconnected element should also use fixed viewport fallback
    const detached = document.createElement('input')
    loader.showNotice(detached, 'Detached element error', 5000)
    const detachedNotice = document.querySelector<HTMLElement>(
      '.input-loader-notice',
    )
    expect(detachedNotice).not.toBeNull()
    expect(detachedNotice!.textContent).toBe('Detached element error')
    expect(window.getComputedStyle(detachedNotice!).position).toBe('fixed')
  })

  it('keeps short notices single-line pill-shaped and wraps long error messages within max-width and viewport', () => {
    const viewportWidth =
      document.documentElement.clientWidth || window.innerWidth

    loader.showNotice(input, 'Translation timed out', 5000)
    const shortNotice = document.querySelector<HTMLElement>(
      '.input-loader-notice',
    )
    expect(shortNotice).not.toBeNull()
    const shortRect = shortNotice!.getBoundingClientRect()
    expect(shortRect.height).toBeLessThan(36)

    const longMessage =
      'Insufficient credits — top up at https://imp.rxliuli.com/buy/very-long-unbroken-error-token-1234567890abcdefghijklmnopqrstuvwxyz'
    loader.showNotice(input, longMessage, 5000)
    const longNotice = document.querySelector<HTMLElement>(
      '.input-loader-notice',
    )
    expect(longNotice).not.toBeNull()
    const longRect = longNotice!.getBoundingClientRect()
    const maxAllowedWidth = Math.min(360, viewportWidth - 16)
    expect(longRect.width).toBeLessThanOrEqual(maxAllowedWidth + 1)
    expect(longRect.height).toBeGreaterThan(shortRect.height)
    expect(longRect.left).toBeGreaterThanOrEqual(0)
    expect(longRect.right).toBeLessThanOrEqual(viewportWidth + 1)

    // Also verify long message in fixed (null-element) mode stays contained
    loader.showNotice(null, longMessage, 5000)
    const fixedLongNotice = document.querySelector<HTMLElement>(
      '.input-loader-notice',
    )
    expect(fixedLongNotice).not.toBeNull()
    const fixedRect = fixedLongNotice!.getBoundingClientRect()
    expect(fixedRect.width).toBeLessThanOrEqual(maxAllowedWidth + 1)
    expect(fixedRect.height).toBeGreaterThan(shortRect.height)
    expect(fixedRect.left).toBeGreaterThanOrEqual(0)
    expect(fixedRect.right).toBeLessThanOrEqual(viewportWidth + 1)
  })
})
