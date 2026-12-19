// Profile-only compatibility layer. Window retains native order and Tab retains
// command/focus identity. Browser metadata comes from the indexed records.
import { isSafari } from 'libs/browserCapabilities'
import { action, createAtom, makeObservable, observable } from 'mobx'
import {
  IndexedWorkspace,
  type TabInfo,
  type WindowOrder,
} from 'stores/IndexedWorkspace'
import type { TabData } from 'stores/tabData'
import type Window from 'stores/Window'
import type Tab from 'stores/Tab'

declare const __PLAIN_RECORDS__: boolean

const byWindow = new WeakMap<Window, IndexedWorkspace>()
function records(win: Window) {
  let data = byWindow.get(win)
  if (!data) {
    data = __PLAIN_RECORDS__
      ? new IndexedWorkspace({ sparse: isSafari })
      : new IndexedWorkspace({
          sparse: isSafari,
          tabs: observable.map<number, TabInfo>(undefined, { deep: false }),
          windows: observable.map<number, WindowOrder>(undefined, {
            deep: false,
          }),
        })
    byWindow.set(win, data)
  }
  return data
}

// The real UI has MobX derivations outside React (search, layout, focus).
// Connect native map subscriptions to those same consumers on demand.
const atoms = new WeakMap<
  Tab,
  { data: IndexedWorkspace; signal: ReturnType<typeof createAtom> }
>()
function observe(tab: Tab, data: IndexedWorkspace) {
  let atom = atoms.get(tab)
  if (atom?.data !== data) {
    let stop: (() => void) | undefined
    const id = tab.id
    const signal = createAtom(
      'tab record',
      () => {
        stop = data.subscribeTab(id, () => signal.reportChanged())
      },
      () => stop?.(),
    )
    atom = { data, signal }
    atoms.set(tab, atom)
  }
  atom.signal.reportObserved()
}

function normalize(
  tab: chrome.tabs.Tab | Tab,
  win: Window,
  position = 0,
): TabInfo {
  return {
    id: tab.id,
    windowId: win.id,
    index: tab.index ?? position,
    groupId: tab.groupId ?? -1,
    active: !!tab.active,
    pinned: !!tab.pinned,
    incognito: tab.incognito ?? !!win.incognito,
    discarded: 'discarded' in tab && !!tab.discarded,
    titleUnavailable: 'titleUnavailable' in tab && !!tab.titleUnavailable,
    title: tab.title ?? '',
    url: tab.url ?? '',
    favIconUrl: tab.favIconUrl ?? '',
    cookieStoreId: 'cookieStoreId' in tab ? tab.cookieStoreId : '',
  }
}

// A selection can still reference the source model until the asynchronous
// attach finishes. Keep its last values with that model, never with a reused ID.
const detached = new WeakMap<Tab, TabInfo>()
const fields = [
  'title',
  'titleUnavailable',
  'url',
  'favIconUrl',
  'cookieStoreId',
  'incognito',
  'active',
  'pinned',
  'groupId',
  'discarded',
] as const
const descriptors = Object.fromEntries(
  fields.map((key) => [
    key,
    {
      configurable: true,
      enumerable: true,
      get(this: Tab) {
        const data = records(this.win)
        if (__PLAIN_RECORDS__) observe(this, data)
        return (data.tab(this.id) ?? detached.get(this))?.[key]
      },
    },
  ]),
)

export const tabData: TabData = {
  read(win, tabs) {
    const data = records(win)
    if (
      !data.beginRead()([
        {
          id: win.id,
          incognito: !!win.incognito,
          tabs: tabs.map((tab, i) => normalize(tab, win, i)),
        },
      ])
    )
      throw new Error('Invalid workspace snapshot')
  },
  bind(tab, info, win) {
    const data = records(win)
    if (
      !data.tab(info.id) &&
      !data.apply({ type: 'create', tab: normalize(info, win) })
    )
      throw new Error('Invalid workspace insertion')
    Object.assign(tab, info)
    tab.win = win
    Object.defineProperties(tab, descriptors)
    makeObservable(tab, {
      win: observable.ref,
      windowId: observable,
      index: observable,
      iconUrl: observable,
      removing: observable,
      isHovered: observable,
      remove: action,
      setHovered: action,
      setUrlIcon: action,
    })
  },
  activate(win, id) {
    records(win).apply({ type: 'activate', windowId: win.id, id })
  },
  update(tab, info) {
    const data = records(tab.win)
    if (!data.apply({ type: 'update', tab: normalize(info, tab.win) }))
      throw new Error('Invalid workspace update')
  },
  remove(win, ids) {
    const data = records(win)
    for (const id of ids) {
      const model = win.getTabById(id)
      const info = data.tab(id)
      if (model && info) detached.set(model, info)
    }
    if (ids.size === 1) {
      const [id] = ids
      data.apply({ type: 'remove', windowId: win.id, id })
      return
    }
    // Project a bulk close once. Rebuilding order per member is quadratic.
    const tabs: TabInfo[] = []
    const order = data.order(win.id)
    for (const [position, id] of order.ids.entries()) {
      if (ids.has(id)) continue
      const tab = data.tab(id)
      tabs.push({ ...tab, index: tab.index - position + tabs.length })
    }
    if (!data.beginRead()([{ id: win.id, incognito: order.incognito, tabs }]))
      throw new Error('Invalid workspace removal')
  },
  move(win, id, from, to) {
    if (!records(win).apply({ type: 'move', windowId: win.id, id, from, to }))
      throw new Error('Invalid workspace move')
  },
}
