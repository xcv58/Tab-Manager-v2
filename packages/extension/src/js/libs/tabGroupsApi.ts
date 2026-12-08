import { browser } from 'libs'
import log from 'libs/log'

type TabGroupEventTarget = Pick<
  NonNullable<typeof browser.tabGroups>,
  'onCreated' | 'onRemoved' | 'onMoved' | 'onUpdated'
>

type TabGroupListeners = {
  onRemoved: (tabGroup: TabGroup) => void
  onTabGroup: (tabGroup: TabGroup) => void
}

export type TabGroup = {
  collapsed: boolean
  color: string
  id: number
  shared?: boolean
  title?: string
  windowId: number
}

const getBrowserTabGroupsApi = () => browser.tabGroups

const getChromeTabGroupsApi = () => {
  if (typeof chrome === 'undefined') {
    return undefined
  }
  return chrome.tabGroups
}

const bindTabGroupListeners = (
  api: TabGroupEventTarget,
  listeners: TabGroupListeners,
) => {
  api.onCreated.addListener(listeners.onTabGroup)
  api.onRemoved.addListener(listeners.onRemoved)
  api.onMoved.addListener(listeners.onTabGroup)
  api.onUpdated.addListener(listeners.onTabGroup)
  return () => {
    api.onCreated.removeListener(listeners.onTabGroup)
    api.onRemoved.removeListener(listeners.onRemoved)
    api.onMoved.removeListener(listeners.onTabGroup)
    api.onUpdated.removeListener(listeners.onTabGroup)
  }
}

const withChromeCallback = <T>(
  runner: (callback: (result: T) => void) => void,
) => {
  return new Promise<T>((resolve, reject) => {
    runner((result) => {
      const lastError = chrome.runtime?.lastError
      if (lastError) {
        reject(new Error(lastError.message))
        return
      }
      resolve(result)
    })
  })
}

export const tabGroupsApi = {
  query: async (): Promise<TabGroup[]> => {
    const browserApi = getBrowserTabGroupsApi()
    if (browserApi?.query) {
      const tabGroups = await browserApi.query({})
      return Array.isArray(tabGroups) ? (tabGroups as TabGroup[]) : []
    }
    const chromeApi = getChromeTabGroupsApi()
    if (chromeApi?.query) {
      return withChromeCallback<TabGroup[]>((callback) => {
        chromeApi.query({}, (groups) => {
          callback((groups || []) as TabGroup[])
        })
      })
    }
    return []
  },

  get: async (groupId: number): Promise<TabGroup | null> => {
    const browserApi = getBrowserTabGroupsApi()
    if (browserApi?.get) {
      try {
        const tabGroup = await browserApi.get(groupId)
        return (tabGroup || null) as TabGroup | null
      } catch (error) {
        log.error('TabGroupStore.getGroup failed via browser API', {
          groupId,
          error,
        })
      }
    }
    const chromeApi = getChromeTabGroupsApi()
    if (chromeApi?.get) {
      try {
        return await withChromeCallback<TabGroup | null>((callback) => {
          chromeApi.get(groupId, (result) => {
            callback((result || null) as TabGroup | null)
          })
        })
      } catch (error) {
        log.error('TabGroupStore.getGroup failed via chrome API', {
          groupId,
          error,
        })
      }
    }
    return null
  },

  update: async (
    groupId: number,
    updateProperties: chrome.tabGroups.UpdateProperties,
  ): Promise<TabGroup | null> => {
    let browserError = null
    const browserApi = getBrowserTabGroupsApi()
    if (browserApi?.update) {
      try {
        const updated = await browserApi.update(groupId, updateProperties)
        return (updated || null) as TabGroup | null
      } catch (error) {
        browserError = error
      }
    }
    const chromeApi = getChromeTabGroupsApi()
    if (chromeApi?.update) {
      return withChromeCallback<TabGroup | null>((callback) => {
        chromeApi.update(groupId, updateProperties, (updated) => {
          callback((updated || null) as TabGroup | null)
        })
      })
    }
    if (browserError) {
      throw browserError
    }
    throw new Error('tabGroups.update API is unavailable')
  },

  move: async (
    groupId: number,
    moveProperties: chrome.tabGroups.MoveProperties,
  ): Promise<TabGroup | null> => {
    const browserApi = getBrowserTabGroupsApi()
    if (browserApi?.move) {
      const updated = await browserApi.move(groupId, moveProperties)
      return (updated || null) as TabGroup | null
    }
    const chromeApi = getChromeTabGroupsApi()
    if (chromeApi?.move) {
      return withChromeCallback<TabGroup | null>((callback) => {
        chromeApi.move(groupId, moveProperties, (tabGroup) => {
          callback((tabGroup || null) as TabGroup | null)
        })
      })
    }
    return null
  },

  addListeners: (listeners: TabGroupListeners) => {
    const browserApi = getBrowserTabGroupsApi()
    if (browserApi) {
      return bindTabGroupListeners(browserApi, listeners)
    }
    const chromeApi = getChromeTabGroupsApi()
    if (chromeApi) {
      return bindTabGroupListeners(chromeApi, listeners)
    }
    return null
  },

  getNoGroupId: () => {
    const browserApi = getBrowserTabGroupsApi()
    if (browserApi?.TAB_GROUP_ID_NONE != null) {
      return browserApi.TAB_GROUP_ID_NONE
    }
    const chromeApi = getChromeTabGroupsApi()
    if (chromeApi?.TAB_GROUP_ID_NONE != null) {
      return chromeApi.TAB_GROUP_ID_NONE
    }
    return null
  },

  hasApi: () => {
    return !!(getBrowserTabGroupsApi() || getChromeTabGroupsApi())
  },

  canMove: () => {
    return !!(getBrowserTabGroupsApi()?.move || getChromeTabGroupsApi()?.move)
  },

  canUpdate: () => {
    return !!(
      getBrowserTabGroupsApi()?.update || getChromeTabGroupsApi()?.update
    )
  },
}

export const groupTabsInBrowser = async (
  options: chrome.tabs.GroupOptions,
): Promise<number | null> => {
  if (browser.tabs?.group) {
    return browser.tabs.group(options)
  }
  if (typeof chrome !== 'undefined' && chrome.tabs?.group) {
    return await new Promise((resolve, reject) => {
      chrome.tabs.group(options, (newGroupId) => {
        const lastError = chrome.runtime?.lastError
        if (lastError) {
          reject(new Error(lastError.message))
          return
        }
        resolve(newGroupId ?? null)
      })
    })
  }
  return null
}

export const updateTabGroupInBrowser = async (
  groupId: number,
  updateProperties: chrome.tabGroups.UpdateProperties,
): Promise<TabGroup | null> => {
  const updated = await tabGroupsApi.update(groupId, updateProperties)
  if (updated) {
    return updated
  }
  const latest = await tabGroupsApi.get(groupId)
  if (latest) {
    return latest
  }
  throw new Error('tabGroups.update returned no value')
}
