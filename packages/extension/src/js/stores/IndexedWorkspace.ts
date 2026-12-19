// Local experiment for #2747. Inputs are already filtered to a single manager's
// access scope. No browser API, persistence or reactive library lives here.
export type TabInfo = Readonly<{
  id: number
  windowId: number
  index: number
  groupId: number
  active: boolean
  pinned: boolean
  incognito: boolean
  discarded: boolean
  title?: string
  titleUnavailable?: boolean
  url?: string
  favIconUrl?: string
  cookieStoreId?: string
}>

export type WindowInfo = Readonly<{
  id: number
  incognito: boolean
  tabs: readonly TabInfo[]
}>

export type WindowOrder = Readonly<{
  incognito: boolean
  ids: readonly number[]
  groups: ReadonlyMap<number, readonly number[]>
}>

export type TabEvent =
  | { type: 'activate'; windowId: number; id: number }
  | { type: 'update' | 'create'; tab: TabInfo }
  | { type: 'remove' | 'detach'; windowId: number; id: number }
  | { type: 'move'; windowId: number; id: number; from: number; to: number }

type Listener = () => void

// Copy only scalar fields used by this experiment. A new populated snapshot
// often contains new object identities for every tab, even on an idle window.
function record(tab: TabInfo, previous?: TabInfo): TabInfo {
  const {
    id,
    windowId,
    index,
    groupId,
    active,
    pinned,
    incognito,
    discarded,
    title,
    titleUnavailable,
    url,
    favIconUrl,
    cookieStoreId,
  } = tab
  if (
    previous &&
    previous.windowId === windowId &&
    previous.index === index &&
    previous.groupId === groupId &&
    previous.active === active &&
    previous.pinned === pinned &&
    previous.incognito === incognito &&
    previous.discarded === discarded &&
    previous.title === title &&
    previous.titleUnavailable === titleUnavailable &&
    previous.url === url &&
    previous.favIconUrl === favIconUrl &&
    previous.cookieStoreId === cookieStoreId
  )
    return previous
  return {
    id,
    windowId,
    index,
    groupId,
    active,
    pinned,
    incognito,
    discarded,
    title,
    titleUnavailable,
    url,
    favIconUrl,
    cookieStoreId,
  }
}

export class IndexedWorkspace {
  private readonly tabs: Map<number, TabInfo>
  private readonly windows: Map<number, WindowOrder>
  private readonly sparse: boolean
  private active = new Map<number, number>()
  private tabListeners = new Map<number, Set<Listener>>()
  private orderListeners = new Map<number, Set<Listener>>()
  private pending = new Set<Listener>()
  private revision = 0
  private pendingReads = new Map<number, number>()

  // The profiler can supply shallow observable maps to measure the cost of
  // reactivity while keeping the indexes and event algorithms identical.
  constructor(
    options: {
      tabs?: Map<number, TabInfo>
      windows?: Map<number, WindowOrder>
      sparse?: boolean
    } = {},
  ) {
    this.tabs = options.tabs ?? new Map()
    this.windows = options.windows ?? new Map()
    this.sparse = options.sparse ?? false
  }

  tab(id: number) {
    return this.tabs.get(id)
  }

  order(windowId: number) {
    return this.windows.get(windowId)
  }

  subscribeTab(id: number, fn: Listener) {
    return this.subscribe(this.tabListeners, id, fn)
  }

  subscribeOrder(id: number, fn: Listener) {
    return this.subscribe(this.orderListeners, id, fn)
  }

  private subscribe(
    listeners: Map<number, Set<Listener>>,
    id: number,
    fn: Listener,
  ) {
    const set = listeners.get(id) ?? new Set<Listener>()
    listeners.set(id, set)
    set.add(fn)
    return () => {
      set.delete(fn)
      if (!set.size) listeners.delete(id)
    }
  }

  private notify() {
    if (!this.pending.size) return
    const listeners = this.pending
    this.pending = new Set()
    listeners.forEach((fn) => fn())
  }

  private setTab(id: number, tab?: TabInfo) {
    if (tab) this.tabs.set(id, tab)
    else this.tabs.delete(id)
    this.tabListeners.get(id)?.forEach((fn) => this.pending.add(fn))
  }

  // Reserve a read before awaiting browser data. An event in another window
  // does not invalidate a scoped read. A full snapshot must cover all events.
  private reserveRead(windowId?: number) {
    const revision = ++this.revision
    if (windowId === undefined) {
      this.pendingReads.clear()
      return () => this.revision === revision
    }
    this.pendingReads.set(windowId, revision)
    return () =>
      this.pendingReads.get(windowId) === revision &&
      this.pendingReads.delete(windowId)
  }

  // Supply [] for a closed window. False means the caller needs to reconcile.
  // Validate the entire input before mutating either index.
  beginRead(windowId?: number) {
    const current = this.reserveRead(windowId)
    return (snapshot: readonly WindowInfo[]) => {
      if (!current()) return false
      this.revision++
      const windows = new Set<number>()
      const tabs = new Set<number>()
      const ordered: WindowInfo[] = []
      for (const win of snapshot) {
        if (
          windows.has(win.id) ||
          (windowId !== undefined && win.id !== windowId)
        )
          return false
        windows.add(win.id)
        const sorted = [...win.tabs].sort((a, b) => a.index - b.index)
        let hasActive = false
        for (const [i, tab] of sorted.entries()) {
          if (
            tabs.has(tab.id) ||
            tab.windowId !== win.id ||
            tab.incognito !== win.incognito ||
            (tab.active && hasActive) ||
            !Number.isSafeInteger(tab.index) ||
            (this.sparse
              ? tab.index <= (sorted[i - 1]?.index ?? -1)
              : tab.index !== i)
          )
            return false
          // A transfer out of a different live window needs both owners.
          if (windowId !== undefined) {
            const owner = this.tab(tab.id)?.windowId
            if (owner !== undefined && owner !== windowId) return false
          }
          hasActive ||= tab.active
          tabs.add(tab.id)
        }
        ordered.push({ ...win, tabs: sorted })
      }
      const scope = windowId === undefined ? this.windows.keys() : [windowId]
      for (const id of scope) {
        const previous = this.order(id)
        if (!previous) continue
        for (const key of previous.ids) {
          if (!tabs.has(key)) this.setTab(key)
        }
        if (windows.has(id)) continue
        this.windows.delete(id)
        this.active.delete(id)
        this.orderListeners.get(id)?.forEach((fn) => this.pending.add(fn))
      }
      for (const win of ordered) this.replace(win.id, win.incognito, win.tabs)
      this.notify()
      return true
    }
  }

  private replace(
    windowId: number,
    incognito: boolean,
    tabs: readonly TabInfo[],
  ) {
    const old = this.order(windowId)
    let changed =
      !old || old.incognito !== incognito || old.ids.length !== tabs.length
    this.active.delete(windowId)
    for (let i = 0; i < tabs.length; i++) {
      const tab = tabs[i]
      const previous = this.tab(tab.id)
      if (old?.ids[i] !== tab.id || previous?.groupId !== tab.groupId)
        changed = true
      if (tab.active) this.active.set(windowId, tab.id)
      const next = tab === previous ? previous : record(tab, previous)
      if (next !== previous) this.setTab(tab.id, next)
    }
    if (!changed) return
    const groups = new Map<number, number[]>()
    const ids = tabs.map(({ id, groupId }) => {
      if (groupId >= 0) {
        const members = groups.get(groupId) ?? []
        members.push(id)
        groups.set(groupId, members)
      }
      return id
    })
    this.windows.set(windowId, { incognito, ids, groups })
    this.orderListeners.get(windowId)?.forEach((fn) => this.pending.add(fn))
  }

  beginAttach(windowId: number, id: number, index: number) {
    const current = this.reserveRead(windowId)
    return (tab: TabInfo | undefined) => {
      if (
        !current() ||
        !tab ||
        tab.id !== id ||
        tab.windowId !== windowId ||
        tab.index !== index
      )
        return false
      return this.apply({ type: 'create', tab })
    }
  }

  apply(event: TabEvent) {
    // Count even an acknowledgement for a missing tab during an attach read.
    this.revision++
    this.pendingReads.delete(
      'tab' in event ? event.tab.windowId : event.windowId,
    )
    const applied = this.reduce(event)
    this.notify()
    return applied
  }

  private reduce(event: TabEvent): boolean {
    const { windowId, id } = 'tab' in event ? event.tab : event
    const order = this.order(windowId)
    const current = this.tab(id)
    if (!order || (current && current.windowId !== windowId)) return false
    if ('tab' in event && event.tab.incognito !== order.incognito) return false
    if (event.type === 'activate') {
      if (!current) return false
      if (current.active) return true
      const old = this.active.get(windowId)
      if (old !== undefined)
        this.setTab(old, { ...this.tab(old)!, active: false })
      this.setTab(id, { ...current, active: true })
      this.active.set(windowId, id)
      return true
    }
    if (event.type === 'update') {
      if (!current) return false
      // Activation and structural events own these fields. A complete browser
      // tab accompanying a title change can have a stale position.
      const next = record(
        { ...event.tab, index: current.index, active: current.active },
        current,
      )
      if (next === current) return true
      if (next.groupId === current.groupId) this.setTab(id, next)
      else
        this.replace(
          windowId,
          order.incognito,
          order.ids.map((key) => (key === id ? next : this.tab(key)!)),
        )
      return true
    }
    // Rebuild only the affected window on structural events. Native indexes
    // may contain gaps where Safari has omitted inaccessible tabs.
    if (event.type === 'create') {
      const { tab } = event
      if (current) return current.index === tab.index
      if (
        !Number.isSafeInteger(tab.index) ||
        tab.index < 0 ||
        (!this.sparse && tab.index > order.ids.length)
      )
        return false
      const tabs = order.ids.map((key) => {
        const row = this.tab(key)!
        const index = row.index + Number(row.index >= tab.index)
        const active = row.active && !tab.active
        return index === row.index && active === row.active
          ? row
          : { ...row, index, active }
      })
      const at = tabs.findIndex((row) => row.index > tab.index)
      tabs.splice(at < 0 ? tabs.length : at, 0, tab)
      this.replace(windowId, order.incognito, tabs)
      return true
    }
    if (!current) return event.type === 'remove' || event.type === 'detach'
    const tabs = order.ids.map((key) => this.tab(key)!)
    if (event.type === 'move') {
      const { from, to } = event
      if (
        !Number.isSafeInteger(to) ||
        from !== current.index ||
        to < 0 ||
        to >= tabs.length ||
        tabs[from]?.id !== id ||
        tabs[to].index !== to
      )
        return false
      if (from === to) return true
      tabs.splice(from, 1)
      tabs.splice(to, 0, current)
      for (let i = Math.min(from, to); i <= Math.max(from, to); i++)
        tabs[i] = { ...tabs[i], index: i }
    } else {
      const at = tabs.indexOf(current)
      tabs.splice(at, 1)
      this.setTab(id)
      for (let i = at; i < tabs.length; i++)
        tabs[i] = { ...tabs[i], index: tabs[i].index - 1 }
    }
    this.replace(windowId, order.incognito, tabs)
    return true
  }
}
