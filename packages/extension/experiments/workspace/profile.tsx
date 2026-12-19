// Three ways to store the same synthetic workspace. Measure only the data
// layer and a fixed viewport. The extension's full layout is outside this run.
import React, { Profiler, useCallback, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { observable, runInAction } from 'mobx'
import { observer } from 'mobx-react-lite'
import Store from 'stores'
import Window from 'stores/Window'
import {
  createDemoWindow,
  createSampleTab,
  type DemoWindow,
} from 'demo/fixtures'
import {
  IndexedWorkspace,
  type TabEvent,
  type TabInfo,
  type WindowOrder,
} from 'stores/IndexedWorkspace'

const store = new Store()
const ws = store.windowStore
runInAction(() => {
  ws.windowLoadState = 'ready'
})
type Row = Pick<TabInfo, 'id' | 'active' | 'title'>

function current() {
  return {
    read(windows: DemoWindow[]) {
      const previous = new Map(ws.windows.map((win) => [win.id, win]))
      const tabs = new Map(
        ws.windows.flatMap((win) =>
          win.tabs.map((tab) => [tab.id, tab] as const),
        ),
      )
      ws.windows = windows.map((info) => {
        const win =
          previous.get(info.id) ?? new Window({ ...info, tabs: [] }, store)
        win.updateSnapshot(info as unknown as chrome.windows.Window, tabs)
        // Materialize the same group membership index as the candidates.
        void win.tabsByGroupId
        return win
      })
    },
    apply(event: TabEvent) {
      switch (event.type) {
        case 'activate':
          return ws.onActivated({ windowId: event.windowId, tabId: event.id })
        case 'update':
          return ws.onUpdated(
            event.tab.id,
            { title: event.tab.title },
            event.tab as unknown as Parameters<typeof ws.onUpdated>[2],
          )
        case 'move':
          return ws.onMoved(event.id, {
            windowId: event.windowId,
            fromIndex: event.from,
            toIndex: event.to,
          })
        case 'remove':
          return ws.onRemoved(event.id, {
            windowId: event.windowId,
            isWindowClosing: false,
          })
        case 'create':
          return ws.onCreated(event.tab as chrome.tabs.Tab)
        case 'detach':
          return ws.onDetached(event.id, { oldWindowId: event.windowId })
      }
    },
    visibleIds: () => ws.windows[0].tabs.slice(0, 20).map((t) => t.id),
    row(id: number): Row | undefined {
      return ws.windows[0].getTabById(id)
    },
    records() {
      return ws.windows.flatMap((win) => win.tabs)
    },
  }
}

function indexed(shallow: boolean) {
  const data = shallow
    ? new IndexedWorkspace({
        tabs: observable.map<number, TabInfo>(undefined, { deep: false }),
        windows: observable.map<number, WindowOrder>(undefined, {
          deep: false,
        }),
      })
    : new IndexedWorkspace()
  let ids: number[] = []
  return {
    read(windows: DemoWindow[]) {
      ids = windows.map((win) => win.id)
      if (!data.beginRead()(windows))
        throw new Error('Cannot profile an incomplete snapshot')
    },
    apply(event: TabEvent) {
      if (!data.apply(event))
        throw new Error('Unexpected reconciliation during ' + event.type)
    },
    visibleIds: () => data.order(1)!.ids.slice(0, 20),
    subscribeOrder: (fn: () => void) => data.subscribeOrder(1, fn),
    order: () => data.order(1),
    row: (id: number) => data.tab(id),
    records: () =>
      ids.flatMap((id) => data.order(id)!.ids.map((key) => data.tab(key)!)),
    subscribe: (id: number, fn: () => void) => data.subscribeTab(id, fn),
  }
}

type Variant = 'current' | 'shallow' | 'plain'
type Model = ReturnType<typeof current> | ReturnType<typeof indexed>
const fixture = (count: number, width: number) =>
  Array.from({ length: count / width }, (_, w) =>
    createDemoWindow(
      w + 1,
      Array.from({ length: width }, (_, index) => ({
        ...createSampleTab(w * width + index + 1, w + 1, index),
        groupId: width === count ? 101 : -1,
      })),
    ),
  )

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
function time(work: () => void) {
  const start = performance.now()
  work()
  return performance.now() - start
}

function session(variant: Variant, count: number, width: number) {
  const source = fixture(count, width)
  const model: Model =
    variant === 'current' ? current() : indexed(variant === 'shallow')
  const write = (work: () => void) =>
    variant === 'plain' ? work() : runInAction(work)
  const apply = (event: TabEvent) => write(() => model.apply(event))
  const load = () => {
    let input: DemoWindow[]
    const cloneMs = time(() => {
      input = structuredClone(source)
    })
    const readMs = time(() => write(() => model.read(input)))
    return { cloneMs, readMs }
  }
  const host = document.createElement('main')
  document.body.appendChild(host)
  const root = createRoot(host)
  let commits = 0
  let renders = 0
  function view(row: Row) {
    renders++
    return <div data-active={row.active}>{row.title}</div>
  }
  const RowView =
    variant === 'plain' && 'subscribe' in model
      ? function Plain({ id }: { id: number }) {
          const subscribe = useCallback(
            (fn: () => void) => model.subscribe(id, fn),
            [id],
          )
          return view(useSyncExternalStore(subscribe, () => model.row(id))!)
        }
      : observer(({ id }: { id: number }) => view(model.row(id)!))

  const rows = () =>
    model.visibleIds().map((id) => <RowView key={id} id={id} />)
  const Viewport =
    variant === 'plain' && 'subscribeOrder' in model
      ? function PlainViewport() {
          useSyncExternalStore(model.subscribeOrder, model.order)
          return <>{rows()}</>
        }
      : observer(() => <>{rows()}</>)
  return {
    load,
    async measure() {
      const refreshMs = load().readMs
      const mountMs = time(() =>
        flushSync(() =>
          root.render(
            <Profiler
              id="viewport"
              onRender={() => {
                commits++
              }}
            >
              <Viewport />
            </Profiler>,
          ),
        ),
      )
      await frame()
      renders = commits = 0
      const start = performance.now()
      apply({ type: 'activate', windowId: 1, id: 2 })
      await frame()
      await frame()
      const twoFramesMs = performance.now() - start
      const activationRenders = renders
      const activationCommits = commits
      renders = commits = 0
      const offscreen = source[0].tabs[width - 1]
      flushSync(() =>
        apply({ type: 'update', tab: { ...offscreen, title: 'Background' } }),
      )
      const backgroundCommits = commits
      const backgroundRenders = renders
      const burstSize = 100
      const activate = Array.from(
        { length: burstSize },
        (_, i): TabEvent => ({
          type: 'activate',
          windowId: 1,
          id: 1 + ((i + 2) % width),
        }),
      )
      const all = source.flatMap((win) => win.tabs)
      const updates = Array.from({ length: burstSize }, (_, i): TabEvent => {
        const tab = all[Math.floor((i * count) / burstSize)]
        return {
          type: 'update',
          tab: {
            ...tab,
            title: 'Updated ' + i,
            active:
              tab.index === (tab.windowId === 1 ? (burstSize + 1) % width : 0),
          },
        }
      })
      const replacement = { ...source[0].tabs[width - 1], id: count + 1 }
      const order: TabEvent[] = [
        { type: 'move', windowId: 1, id: width, from: width - 1, to: 1 },
        { type: 'move', windowId: 1, id: width, from: 1, to: width - 1 },
        { type: 'remove', windowId: 1, id: width },
        { type: 'create', tab: replacement },
      ]
      // Time dispatch separately from React's subsequent batched commits.
      const burst = (events: TabEvent[]) => {
        let ms = 0
        flushSync(() => {
          ms = time(() => events.forEach(apply))
        })
        return ms
      }
      const activateMs = burst(activate)
      const updatesMs = burst(updates)
      const orderMs = burst(order)
      const records = model.records()
      const summary = {
        firstActiveId: records.find((t) => t.active)?.id,
        tabs: records.length,
        active: records.filter((t) => t.active).length,
        changed: records.filter((t) => t.title?.startsWith('Updated ')).length,
        misplaced: records.filter(
          (t, i) =>
            t.id !== (i === width - 1 ? count + 1 : i + 1) ||
            t.index !== i % width,
        ).length,
      }
      return {
        refreshMs,
        mountMs,
        twoFramesMs,
        activationRenders,
        activationCommits,
        backgroundCommits,
        backgroundRenders,
        activateMs,
        updatesMs,
        orderMs,
        summary,
      }
    },
    dispose() {
      root.unmount()
      host.remove()
      runInAction(() => {
        ws.windows = []
      })
    },
  }
}

Object.assign(window, { session })
