import log from 'libs/log'
import { normalizeWindowLabel, windowLabelStorageKey } from 'libs/windowLabel'

type WindowLabelBrowser = {
  storage?: {
    session?: {
      set: (entries: Record<string, string>) => Promise<void>
      remove: (key: string) => Promise<void>
    }
  }
  windows: {
    get: (id: number) => Promise<unknown>
    onRemoved: { addListener: (listener: (id: number) => void) => void }
  }
}

export const registerWindowLabelActions = (browser: WindowLabelBrowser) => {
  const session = browser.storage?.session
  if (!session) return

  // A window can close after get() succeeds but before set() finishes.
  // Queue saves and cleanup together so that cleanup runs last in that case.
  const pending = new Map<number, Promise<void>>()
  const enqueue = (id: number, operation: () => Promise<void>) => {
    const previous = pending.get(id)
    const current = previous
      ? previous.then(operation, operation)
      : Promise.resolve().then(operation)
    pending.set(id, current)
    return current.finally(() => {
      if (pending.get(id) === current) pending.delete(id)
    })
  }

  browser.windows.onRemoved.addListener((id: number) => {
    void enqueue(id, () => session.remove(windowLabelStorageKey(id))).catch(
      (error: unknown) =>
        log.warn('Could not remove closed window label', error),
    )
  })

  return async ({
    windowId,
    label,
  }: {
    windowId?: unknown
    label?: unknown
  }) => {
    if (
      typeof windowId !== 'number' ||
      !Number.isSafeInteger(windowId) ||
      typeof label !== 'string'
    )
      return { ok: false }

    try {
      await enqueue(windowId, async () => {
        await browser.windows.get(windowId)
        const key = windowLabelStorageKey(windowId)
        const value = normalizeWindowLabel(label)
        if (value) await session.set({ [key]: value })
        else await session.remove(key)
      })
      return { ok: true }
    } catch (error) {
      log.warn('Could not save window label', error)
      return { ok: false }
    }
  }
}
