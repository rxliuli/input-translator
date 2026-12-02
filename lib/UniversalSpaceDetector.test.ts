import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UniversalSpaceDetector } from './UniversalSpaceDetector'
import { commands, userEvent } from 'vitest/browser'

let input: HTMLInputElement
beforeEach(async () => {
  input = document.createElement('input')
  input.type = 'text'
  input.dataset.testid = 'test-input'
  input.value = ''
  document.body.append(input)
  await userEvent.fill(input, 'hello world')
})
afterEach(() => {
  input.remove()
})

describe('UniversalSpaceDetector desktop', () => {
  it('should detect 3 spaces and ignore 4th, 5th, 6th consecutive spaces', async () => {
    const callback = vi.fn()
    const detector = new UniversalSpaceDetector(callback)
    detector.enable()
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(0)
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(0)
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(1)
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(1)
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(1)
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(1)
    detector.disable()
  })
  it('should trigger again after pausing longer than timeout or switching inputs', async () => {
    const callback = vi.fn()
    const detector = new UniversalSpaceDetector(callback)
    detector.enable()

    // First batch of 4 spaces -> triggers once
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(1)

    // Switch immediately to another input -> resets sequence and triggers on 3 spaces
    const otherInput = document.createElement('input')
    otherInput.type = 'text'
    document.body.append(otherInput)
    try {
      await userEvent.fill(otherInput, 'second')
      await userEvent.type(otherInput, ' ')
      await userEvent.type(otherInput, ' ')
      await userEvent.type(otherInput, ' ')
      expect(callback).toHaveBeenCalledTimes(2)
    } finally {
      otherInput.remove()
    }

    // Pause longer than detector.timeout -> resets and triggers again
    await new Promise((r) => setTimeout(r, detector.timeout + 50))
    await userEvent.click(input)
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(3)

    detector.disable()
  })
  it('should not detect if 3 spaces with other characters in between', async () => {
    const callback = vi.fn()
    const detector = new UniversalSpaceDetector(callback)
    detector.enable()
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    await userEvent.type(input, 'k')
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(0)
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(1)
    detector.disable()
  })
  it('should not detect if space typed outside input', async () => {
    const callback = vi.fn()
    const detector = new UniversalSpaceDetector(callback)
    detector.enable()
    input.blur()
    await commands.keypress(' ')
    await commands.keypress(' ')
    await commands.keypress(' ')
    expect(callback).toHaveBeenCalledTimes(0)
    detector.disable()
  })
  it('should detect if space typed inside shadow dom input', async () => {
    const callback = vi.fn()
    const detector = new UniversalSpaceDetector(callback)
    detector.enable()
    const host = document.createElement('div')
    const shadow = host.attachShadow({ mode: 'open' })
    const shadowInput = document.createElement('input')
    shadowInput.type = 'text'
    shadowInput.value = ''
    const shadowButton = document.createElement('button')
    shadowButton.textContent = 'Click me'
    shadow.append(shadowInput)
    shadow.append(shadowButton)
    document.body.append(host)
    await userEvent.fill(shadowInput, 'hello world')
    await userEvent.type(shadowInput, ' ')
    await userEvent.type(shadowInput, ' ')
    await userEvent.type(shadowInput, ' ')
    expect(callback).toHaveBeenCalledTimes(1)
    shadowInput.blur()
    await userEvent.type(document.body, ' ')
    await userEvent.type(document.body, ' ')
    await userEvent.type(document.body, ' ')
    expect(callback).toHaveBeenCalledTimes(1)
    host.remove()
    detector.disable()
  })
  it('should not detect when disabled', async () => {
    const callback = vi.fn()
    const detector = new UniversalSpaceDetector(callback)
    // Not enabled, should not detect
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(0)
    // Enable and detect
    detector.enable()
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(1)
    // Disable and should not detect
    detector.disable()
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(1)
  })
  it('should return enabled state correctly', () => {
    const callback = vi.fn()
    const detector = new UniversalSpaceDetector(callback)
    expect(detector.enabled).toBe(false)
    detector.enable()
    expect(detector.enabled).toBe(true)
    detector.disable()
    expect(detector.enabled).toBe(false)
  })
})

describe('UniversalSpaceDetector mobile', () => {
  beforeEach(() => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
    )
  })
  it('should detect 3 spaces and ignore 4th, 5th, 6th consecutive spaces', async () => {
    const callback = vi.fn()
    const detector = new UniversalSpaceDetector(callback)
    detector.enable()
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(0)
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(0)
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(1)
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(1)
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(1)
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(1)
    detector.disable()
  })
  it('should trigger again after pausing longer than timeout or switching inputs', async () => {
    const callback = vi.fn()
    const detector = new UniversalSpaceDetector(callback)
    detector.enable()

    // First batch of 4 spaces -> triggers once
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(1)

    // Switch immediately to another input -> resets sequence and triggers on 3 spaces
    const otherInput = document.createElement('input')
    otherInput.type = 'text'
    document.body.append(otherInput)
    try {
      await userEvent.fill(otherInput, 'second')
      await userEvent.type(otherInput, ' ')
      await userEvent.type(otherInput, ' ')
      await userEvent.type(otherInput, ' ')
      expect(callback).toHaveBeenCalledTimes(2)
    } finally {
      otherInput.remove()
    }

    // Pause longer than detector.timeout -> resets and triggers again
    await new Promise((r) => setTimeout(r, detector.timeout + 50))
    await userEvent.click(input)
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    await userEvent.type(input, ' ')
    expect(callback).toHaveBeenCalledTimes(3)

    detector.disable()
  })
  it('should detect 3 cjk spaces', async () => {
    const callback = vi.fn()
    const CJKSpace = '　'
    const detector = new UniversalSpaceDetector(callback)
    detector.enable()
    await userEvent.type(input, CJKSpace)
    expect(callback).toHaveBeenCalledTimes(0)
    await userEvent.type(input, CJKSpace)
    expect(callback).toHaveBeenCalledTimes(0)
    await userEvent.type(input, CJKSpace)
    expect(callback).toHaveBeenCalledTimes(1)
    await userEvent.type(input, CJKSpace)
    expect(callback).toHaveBeenCalledTimes(1)
    detector.disable()
  })
})
