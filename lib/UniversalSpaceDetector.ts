import { getActiveElement, isInputElement } from './selection'

export const SPACE_VARIANTS = [
  '\u0020', // Space
  '\u3000', // Ideographic Space - CJK
  '\u00A0', // Non-breaking Space - French
] as const

export function isSpaceKey(key: string | null | undefined): boolean {
  return !!key && (SPACE_VARIANTS as readonly string[]).includes(key)
}

export class UniversalSpaceDetector {
  private isMobile: boolean
  private spaceCount: number
  private lastSpaceTime: number
  private lastTarget: HTMLElement | null = null
  private TIMEOUT: number
  private handler: ((e: KeyboardEvent | InputEvent) => void) | null = null
  private _enabled: boolean = false
  private pendingTimer: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly callback: () => void) {
    this.isMobile = this.detectMobile()
    this.spaceCount = 0
    this.lastSpaceTime = 0
    this.TIMEOUT = this.isMobile ? 800 : 500
  }

  get enabled() {
    return this._enabled
  }

  get timeout() {
    return this.TIMEOUT
  }

  private reset() {
    this.spaceCount = 0
    this.lastSpaceTime = 0
    this.lastTarget = null
  }

  private detectMobile() {
    return (
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
        navigator.userAgent,
      ) ||
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0
    )
  }

  enable() {
    if (this._enabled) return
    this._enabled = true

    if (this.isMobile) {
      this.handler = (e) => {
        this.handleSpace(e as InputEvent, (e as InputEvent).data)
      }
      document.addEventListener('beforeinput', this.handler, true)
    } else {
      this.handler = (e) => {
        this.handleSpace(e as KeyboardEvent, (e as KeyboardEvent).key)
      }
      document.addEventListener('keydown', this.handler, true)
    }
  }

  disable() {
    if (!this._enabled || !this.handler) return
    this._enabled = false

    if (this.isMobile) {
      document.removeEventListener('beforeinput', this.handler, true)
    } else {
      document.removeEventListener('keydown', this.handler, true)
    }
    this.handler = null
    this.reset()
    if (this.pendingTimer !== null) {
      clearTimeout(this.pendingTimer)
      this.pendingTimer = null
    }
  }

  private handleSpace(e: KeyboardEvent | InputEvent, key: string | null) {
    const activeTarget =
      e.target !== null && e.target instanceof HTMLElement
        ? getActiveElement(e.target)
        : null
    if (
      e.target !== null &&
      e.target instanceof HTMLElement &&
      !isInputElement(activeTarget)
    ) {
      this.reset()
      return
    }
    if (!isSpaceKey(key)) {
      this.reset()
      return
    }
    if (activeTarget !== null && this.lastTarget !== activeTarget) {
      this.spaceCount = 0
      this.lastSpaceTime = 0
      this.lastTarget = activeTarget
    }
    const now = Date.now()
    if (now - this.lastSpaceTime > this.TIMEOUT) {
      this.spaceCount = 1
    } else {
      this.spaceCount++
    }
    this.lastSpaceTime = now
    // Trigger once on the 3rd consecutive space; keep counting and refreshing
    // lastSpaceTime on 4th+ consecutive spaces within TIMEOUT so accidental
    // extra spaces (or key-repeat) are ignored instead of starting a new batch.
    if (this.spaceCount !== 3) {
      return
    }
    // Defer invoking the callback to the next macrotask so the 3rd space's
    // keydown -> beforeinput -> DOM insertion -> input cycle finishes first.
    // Otherwise attaching a `beforeinput` cancel listener or snapshotting the
    // input value inside the callback would see the 3rd space itself as an edit.
    if (this.pendingTimer !== null) {
      clearTimeout(this.pendingTimer)
    }
    this.pendingTimer = setTimeout(() => {
      this.pendingTimer = null
      if (this._enabled) {
        this.callback()
      }
    }, 0)
  }
}
