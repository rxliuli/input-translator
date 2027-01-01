import { Label } from '@/components/ui/label'
import {
  NativeSelect,
  NativeSelectOption,
} from '@/components/ui/native-select'
import { langs } from './constants/lang'
import { useEffect, useRef, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  DEFAULT_TIMEOUT_SECONDS,
  MAX_TIMEOUT_SECONDS,
  MIN_TIMEOUT_SECONDS,
  getDefaultSettings,
  getSettings,
  setSyncSettings,
  type Settings,
} from '@/lib/settings'
import { messaging } from '@/lib/messaging'
import { IMP_CONNECT_URL } from '@/lib/imp'
import { cn } from 'cn'
import { FaDiscord } from 'react-icons/fa'
import { ExternalLink, Keyboard } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { ReviewPrompt } from '../components/ReviewPrompt'

const defaultSettings = getDefaultSettings()

type CommandsWithSettings = typeof browser.commands & {
  openShortcutSettings?: () => Promise<void>
}

export function canOpenBrowserShortcuts(): boolean {
  const cmds = browser.commands as CommandsWithSettings | undefined
  if (typeof cmds?.openShortcutSettings === 'function') {
    return true
  }
  return (
    Boolean(cmds) &&
    typeof location !== 'undefined' &&
    location.protocol === 'chrome-extension:'
  )
}

export async function openBrowserShortcuts(): Promise<void> {
  const cmds = browser.commands as CommandsWithSettings | undefined
  if (typeof cmds?.openShortcutSettings === 'function') {
    await cmds.openShortcutSettings()
    return
  }
  await browser.tabs.create({ url: 'chrome://extensions/shortcuts' })
}

export function IndexPage() {
  const [settings, setSettings] = useState<Settings>({})
  const [timeoutInput, setTimeoutInput] = useState<string>('')
  const [translateShortcut, setTranslateShortcut] = useState<
    string | null | undefined
  >(undefined)
  const timeoutFocusedRef = useRef(false)
  const manifestVersion = browser.runtime?.getManifest?.()?.version
  const showShortcutsButton = canOpenBrowserShortcuts()

  useEffect(() => {
    ;(async () => {
      const settings = await getSettings()
      if (settings) {
        setSettings(settings)
        if (!timeoutFocusedRef.current) {
          setTimeoutInput(
            settings.timeout !== undefined ? String(settings.timeout) : '',
          )
        }
      }
    })()
  }, [])

  useEffect(() => {
    let cancelled = false
    const loadShortcut = async () => {
      if (!browser.commands?.getAll) return
      try {
        const all = await browser.commands.getAll()
        if (cancelled) return
        const cmd = all.find((c) => c.name === 'translate')
        if (cmd) {
          setTranslateShortcut(cmd.shortcut || null)
        }
      } catch {
        // Ignore if commands API fails on unsupported platforms
      }
    }
    void loadShortcut()
    const onFocus = () => void loadShortcut()
    window.addEventListener('focus', onFocus)
    return () => {
      cancelled = true
      window.removeEventListener('focus', onFocus)
    }
  }, [])

  // Reload settings whenever storage changes so the options page picks up a
  // new Imp key the connect flow writes in the background (engine + imp)
  // without a manual refresh — the Connected badge re-renders and re-checks
  // because it depends on the key.
  useEffect(() => {
    const listener = () => {
      ;(async () => {
        const settings = await getSettings()
        if (settings) {
          setSettings(settings)
          if (!timeoutFocusedRef.current) {
            setTimeoutInput(
              settings.timeout !== undefined ? String(settings.timeout) : '',
            )
          }
        }
      })()
    }
    browser.storage.onChanged.addListener(listener)
    return () => browser.storage.onChanged.removeListener(listener)
  }, [])

  async function handleChange(value: Partial<Settings>) {
    const newSettings = {
      ...settings,
      ...value,
    } as Settings
    setSettings(newSettings)
    console.log('Saving settings:', newSettings)
    await setSyncSettings(newSettings)
  }

  function handleTimeoutChange(e: React.ChangeEvent<HTMLInputElement>) {
    if (e.target.validity?.badInput) {
      return
    }
    const raw = e.target.value
    setTimeoutInput(raw)
    if (raw.trim() === '') {
      void handleChange({ timeout: undefined })
      return
    }
    const parsed = Number(raw)
    if (
      !Number.isFinite(parsed) ||
      !Number.isInteger(parsed) ||
      parsed < MIN_TIMEOUT_SECONDS
    ) {
      return
    }
    const clamped = Math.min(MAX_TIMEOUT_SECONDS, parsed)
    void handleChange({ timeout: clamped })
  }

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-4 sm:p-6">
      <header className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <img
            src="/icon/128.png"
            alt=""
            width={36}
            height={36}
            className="size-9 shrink-0 rounded-lg border"
          />
          <div className="min-w-0 space-y-0.5">
            <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight">
              <span>Input Translator</span>
              <span className="bg-secondary text-muted-foreground rounded-full border px-2 py-0.5 text-xs font-semibold tracking-normal">
                Settings
              </span>
            </h1>
            <p className="text-muted-foreground text-xs sm:text-sm">
              Configure in-place translation triggers, target language &amp; AI
              engine.
            </p>
          </div>
        </div>
        <Button variant="secondary" className="px-2.5 sm:px-4" asChild>
          <a
            href="https://discord.gg/gFhKUthc88"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Join Group"
          >
            <FaDiscord className="h-4 w-4 text-indigo-500" aria-hidden="true" />
            <span className="hidden sm:inline">Join Group</span>
          </a>
        </Button>
      </header>

      <ReviewPrompt />

      <section aria-labelledby="triggers-heading" className="grid gap-2.5">
        <h2
          id="triggers-heading"
          className="text-muted-foreground text-xs font-semibold tracking-wide"
        >
          Translation Triggers
        </h2>
        <ul className="bg-card text-card-foreground divide-y rounded-lg border shadow-xs">
          <li className="flex items-center justify-between gap-4 px-4 py-3.5">
            <div className="grid gap-0.5">
              <Label
                htmlFor="triple-space"
                className="flex flex-wrap items-center gap-1.5 text-sm font-medium"
              >
                <span>Triple-Space while typing</span>
                <kbd className="bg-muted/70 text-foreground rounded border px-1.5 py-0.5 font-mono text-xs font-medium shadow-[0_1px_0_var(--border)]">
                  Space
                </kbd>
                <span className="text-muted-foreground text-xs font-normal">
                  ×3
                </span>
              </Label>
              <p className="text-muted-foreground text-xs sm:text-[13px]">
                Type in any input box and press Space 3 times to translate in
                place.
              </p>
            </div>
            <Switch
              id="triple-space"
              checked={
                settings?.enableTripleSpace ?? defaultSettings.enableTripleSpace
              }
              onCheckedChange={(checked) =>
                handleChange({ enableTripleSpace: checked })
              }
            />
          </li>

          <li className="flex items-center justify-between gap-4 px-4 py-3.5">
            <div className="grid gap-0.5">
              <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                <span>Keyboard Shortcut</span>
                {translateShortcut ? (
                  <kbd className="bg-muted/70 text-foreground rounded border px-1.5 py-0.5 font-mono text-xs font-medium shadow-[0_1px_0_var(--border)]">
                    {translateShortcut}
                  </kbd>
                ) : translateShortcut === null ? (
                  <span className="bg-secondary text-muted-foreground rounded-full border px-2 py-0.5 text-xs font-normal">
                    Not set
                  </span>
                ) : (
                  <>
                    <kbd className="bg-muted/70 text-foreground rounded border px-1.5 py-0.5 font-mono text-xs font-medium shadow-[0_1px_0_var(--border)]">
                      Alt+T
                    </kbd>
                    <span className="text-muted-foreground text-xs font-normal">
                      /
                    </span>
                    <kbd className="bg-muted/70 text-foreground rounded border px-1.5 py-0.5 font-mono text-xs font-medium shadow-[0_1px_0_var(--border)]">
                      ⌥T
                    </kbd>
                  </>
                )}
              </div>
              <p className="text-muted-foreground text-xs sm:text-[13px]">
                Press inside any focused input field to translate text or
                selection.
              </p>
            </div>
            {showShortcutsButton && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void openBrowserShortcuts()}
              >
                <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Shortcuts</span>
              </Button>
            )}
          </li>

          <li className="flex items-center justify-between gap-4 px-4 py-3.5">
            <div className="grid gap-0.5">
              <div className="text-sm font-medium">
                Right-Click Context Menu
              </div>
              <p className="text-muted-foreground text-xs sm:text-[13px]">
                Right-click inside an editable field →{' '}
                <strong className="text-foreground font-medium">
                  Input Translator
                </strong>{' '}
                to translate or switch language.
              </p>
            </div>
            <span className="bg-secondary text-muted-foreground shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium">
              Always on
            </span>
          </li>
        </ul>
      </section>

      <section aria-labelledby="prefs-heading" className="grid gap-2.5">
        <h2
          id="prefs-heading"
          className="text-muted-foreground text-xs font-semibold tracking-wide"
        >
          Translation Preferences
        </h2>
        <form
          className="bg-card text-card-foreground grid gap-5 rounded-lg border p-4 shadow-xs sm:p-5 [&_[data-slot=native-select-wrapper]]:w-full"
          onSubmit={(e) => e.preventDefault()}
        >
          <div className="grid gap-2">
            <Label htmlFor="translate-language">Translate Language</Label>
            <NativeSelect
              id="translate-language"
              value={settings?.to ?? defaultSettings.to}
              onChange={(e) => handleChange({ to: e.target.value })}
            >
              {Object.entries(langs).map(([key, value]) => (
                <NativeSelectOption key={key} value={key}>
                  {value}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="translate-engine">Engine</Label>
            <NativeSelect
              id="translate-engine"
              value={settings?.engine ?? defaultSettings.engine}
              onChange={(e) =>
                handleChange({ engine: e.target.value as Settings['engine'] })
              }
            >
              <NativeSelectOption value="google">Google</NativeSelectOption>
              <NativeSelectOption value="microsoft">
                Microsoft
              </NativeSelectOption>
              <NativeSelectOption value="imp">Imp Credits</NativeSelectOption>
              <NativeSelectOption value="openai">OpenAI</NativeSelectOption>
            </NativeSelect>
          </div>

          {settings.engine === 'openai' && (
            <OpenAISettings settings={settings} onChange={handleChange} />
          )}

          {settings.engine === 'imp' && (
            <ImpCreditsSection settings={settings} />
          )}

          <div className="grid gap-2">
            <Label htmlFor="timeout">Timeout (seconds)</Label>
            <Input
              id="timeout"
              type="number"
              min={MIN_TIMEOUT_SECONDS}
              max={MAX_TIMEOUT_SECONDS}
              step={1}
              placeholder={String(DEFAULT_TIMEOUT_SECONDS)}
              value={timeoutInput}
              onFocus={() => {
                timeoutFocusedRef.current = true
              }}
              onBlur={() => {
                timeoutFocusedRef.current = false
                setTimeoutInput(
                  settings.timeout !== undefined
                    ? String(settings.timeout)
                    : '',
                )
              }}
              onChange={handleTimeoutChange}
            />
          </div>
        </form>
      </section>

      <footer className="text-muted-foreground flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-xs">
        <a
          href="https://store.rxliuli.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-foreground inline-flex items-center gap-1.5 transition-colors"
        >
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          Explore our other extensions
        </a>
        {manifestVersion && <span>Input Translator v{manifestVersion}</span>}
      </footer>
    </main>
  )
}

function OpenAISettings(props: {
  settings: Settings
  onChange: (value: Partial<Settings>) => void
}) {
  const { settings, onChange } = props
  return (
    <div className="grid gap-5">
      <div className="grid gap-2">
        <Label htmlFor="openai-api-key">OpenAI API Key</Label>
        <Input
          id="openai-api-key"
          type="password"
          value={settings.apiKey}
          onChange={(e) => onChange({ apiKey: e.target.value })}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="openai-model">OpenAI Model</Label>
        <Input
          id="openai-model"
          type="text"
          value={settings.model ?? defaultSettings.model}
          onChange={(e) => onChange({ model: e.target.value })}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="openai-base-url">OpenAI Base URL</Label>
        <Input
          id="openai-base-url"
          type="text"
          value={settings.baseUrl ?? defaultSettings.baseUrl}
          onChange={(e) => onChange({ baseUrl: e.target.value })}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="openai-prompt">OpenAI Prompt</Label>
        <Textarea
          id="openai-prompt"
          rows={4}
          value={settings.prompt ?? defaultSettings.prompt}
          onChange={(e) => onChange({ prompt: e.target.value })}
        />
      </div>
    </div>
  )
}

function ImpCreditsSection({ settings }: { settings: Settings }) {
  const connected = !!settings.imp?.apiKey
  const [connStatus, setConnStatus] = useState<
    'idle' | 'checking' | 'connected' | 'disconnected' | 'unknown'
  >('idle')

  // Auto-verify the stored Imp key when this section shows (and whenever the
  // key changes), so the Connected badge reflects whether the key is still
  // valid rather than just "we have a stored key". Never calls the model —
  // see background.ts's checkConnection handler.
  useEffect(() => {
    if (!connected) {
      setConnStatus('idle')
      return
    }
    let cancelled = false
    setConnStatus('checking')
    ;(async () => {
      let next: 'connected' | 'disconnected' | 'unknown'
      try {
        const result = await messaging.sendMessage('checkConnection')
        next = result.ok ? 'connected' : 'disconnected'
      } catch {
        next = 'unknown'
      }
      if (!cancelled) setConnStatus(next)
    })()
    return () => {
      cancelled = true
    }
  }, [connected, settings.imp?.apiKey])

  function connect() {
    browser.tabs.create({ url: IMP_CONNECT_URL })
  }

  const statusInfo = {
    idle: { dot: 'bg-muted', label: 'Not connected' },
    checking: {
      dot: 'bg-muted animate-pulse',
      label: 'Checking connection…',
    },
    connected: { dot: 'bg-green-500', label: 'Connected to Imp Credits' },
    disconnected: {
      dot: 'bg-red-500',
      label: 'Connection lost — reconnect',
    },
    unknown: { dot: 'bg-amber-500', label: "Couldn't verify connection" },
  }[connStatus]

  return (
    <div className="grid gap-4">
      {connected ? (
        <div className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-2 text-sm">
            <span
              className={cn('size-2 shrink-0 rounded-full', statusInfo.dot)}
            />
            <span className="truncate">{statusInfo.label}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" onClick={connect}>
              Reconnect
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" className="w-full" onClick={connect}>
          Connect Imp Credits
        </Button>
      )}
    </div>
  )
}
