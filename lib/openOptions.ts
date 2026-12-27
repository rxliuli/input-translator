export interface OptionsTabLike {
  id?: number
  windowId?: number
}

export interface OpenOptionsDeps {
  getOptionsUrl: () => string
  queryTabs: (queryInfo: { url: string }) => Promise<OptionsTabLike[]>
  updateTab: (tabId: number, props: { active: boolean }) => Promise<unknown>
  createTab: (props: { url: string }) => Promise<unknown>
  focusWindow?: (windowId: number) => Promise<unknown>
}

export async function openOptionsPage(
  deps: OpenOptionsDeps,
  currentWindowId?: number,
): Promise<void> {
  const url = deps.getOptionsUrl()

  let existingTabs: OptionsTabLike[] = []
  try {
    existingTabs = await deps.queryTabs({ url })
  } catch {
    existingTabs = []
  }

  const existing =
    (currentWindowId != null
      ? existingTabs.find(
          (tab) => tab.id != null && tab.windowId === currentWindowId,
        )
      : undefined) ?? existingTabs.find((tab) => tab.id != null)

  if (existing?.id != null) {
    try {
      await deps.updateTab(existing.id, { active: true })
      if (
        existing.windowId != null &&
        existing.windowId >= 0 &&
        deps.focusWindow
      ) {
        try {
          await deps.focusWindow(existing.windowId)
        } catch {
          // windows.update is unsupported or may fail on mobile browsers
          // (e.g. Firefox for Android, iOS Safari).
        }
      }
      return
    } catch {
      // Tab may have been closed between query and update; fall through to create.
    }
  }

  await deps.createTab({ url })
}
