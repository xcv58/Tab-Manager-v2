export const PRIVATE_HIDDEN_WINDOWS_KEY = 'privateHiddenWindows'
type WindowVisibility = Record<number, boolean>

export type WindowVisibilityUpdate = 'migrate' | WindowVisibility

type StorageArea = {
  get(defaults: Record<string, unknown>): Promise<Record<string, unknown>>
  set(values: Record<string, unknown>): Promise<void>
}

type VisibilityBrowser = {
  storage: { local: StorageArea; session?: StorageArea }
  windows: {
    getAll(): Promise<Pick<chrome.windows.Window, 'id' | 'incognito'>[]>
  }
}

export const readWindowVisibility = (value: unknown): WindowVisibility =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).filter(
          ([id, hidden]) =>
            Number.isInteger(Number(id)) &&
            String(Number(id)) === id &&
            typeof hidden === 'boolean',
        ),
      )
    : {}

let pendingUpdate = Promise.resolve()

const mergeWindowVisibility = async (
  area: StorageArea | undefined,
  key: string,
  changes: WindowVisibility,
  privacy: ReadonlyMap<number, boolean>,
) => {
  if (!area || !Object.keys(changes).length) return
  const current = readWindowVisibility((await area.get({ [key]: {} }))[key])
  for (const id of Object.keys(current)) {
    if (!privacy.has(Number(id))) delete current[id]
  }
  await area.set({ [key]: { ...current, ...changes } })
}

export const updateWindowVisibility = (
  { storage, windows }: VisibilityBrowser,
  update?: WindowVisibilityUpdate,
) => {
  if (!update) return
  const next = pendingUpdate.then(async () => {
    if (update !== 'migrate') {
      const privacy = new Map(
        (await windows.getAll()).map((window) => [
          window.id,
          !!window.incognito,
        ]),
      )
      const regular: WindowVisibility = {}
      const privateWindows: WindowVisibility = {}
      // Classify with live browser metadata and merge only the changed IDs.
      for (const [id, hidden] of Object.entries(readWindowVisibility(update))) {
        const incognito = privacy.get(Number(id))
        if (incognito === undefined) continue
        const target = incognito ? privateWindows : regular
        target[Number(id)] = hidden
      }
      const results = await Promise.allSettled([
        mergeWindowVisibility(storage.local, 'hiddenWindows', regular, privacy),
        mergeWindowVisibility(
          storage.session,
          PRIVATE_HIDDEN_WINDOWS_KEY,
          privateWindows,
          privacy,
        ),
      ])
      for (const result of results) {
        if (result.status === 'rejected') throw result.reason
      }
      return
    }

    // Read storage in the same background queue used for explicit changes.
    // A renderer's initial snapshot can predate changes from other views.
    const [local, session, liveWindows] = await Promise.all([
      storage.local.get({ hiddenWindows: {} }),
      storage.session
        ?.get({ [PRIVATE_HIDDEN_WINDOWS_KEY]: {} })
        .catch(() => undefined),
      windows.getAll(),
    ])
    const hiddenWindows = readWindowVisibility(local.hiddenWindows)
    const privateHiddenWindows =
      session && readWindowVisibility(session[PRIVATE_HIDDEN_WINDOWS_KEY])
    const privacy = new Map(liveWindows.map((win) => [win.id, !!win.incognito]))
    let localChanged = false
    let sessionChanged = false
    for (const [id, hidden] of Object.entries(hiddenWindows)) {
      const windowId = Number(id)
      const incognito = privacy.get(windowId)
      if (incognito === false) continue
      if (incognito && storage.session) {
        // A failed session read leaves the destination unknown. Keep the
        // legacy entry so a later migration can move it without losing it.
        if (!privateHiddenWindows) continue
        if (!(windowId in privateHiddenWindows)) {
          privateHiddenWindows[windowId] = hidden
          sessionChanged = true
        }
      }
      delete hiddenWindows[windowId]
      localChanged = true
    }
    if (sessionChanged)
      await storage.session?.set({
        [PRIVATE_HIDDEN_WINDOWS_KEY]: privateHiddenWindows,
      })
    if (localChanged) await storage.local.set({ hiddenWindows })
  })
  pendingUpdate = next.catch(() => {})
  return next
}
