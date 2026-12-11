import TabHistory from 'background/TabHistory'
import TabCountIcon from 'background/TabCountIcon'
import TreeStyleTabConnection from 'background/TreeStyleTabConnection'
import { registerWindowLabelActions } from 'background/windowLabels'
import { updateWindowVisibility } from 'background/windowVisibility'
import { savePopupGroupRenameOnDisconnect } from 'background/popupGroupRename'
import {
  createToolbarTabGroup,
  discardOrphanedGroupFailures,
  dismissToolbarGroupFailure,
} from 'background/groupCreation'
import actions from 'libs/actions'
import { createWindow, browser, getLastFocusedWindowId } from 'libs'
import {
  forgetManagerTab,
  getManagerSearchContext,
  openManagerTab,
  toggleManagerWindow,
} from 'background/managerViews'

import { setBrowserIcon } from 'libs/verify'

const init = async () => {
  // Edge browser has this issue: https://github.com/GoogleChrome/chrome-extensions-samples/issues/541
  if (browser.omnibox) {
    try {
      browser.omnibox.setDefaultSuggestion({
        description: 'Open tab manager window',
      })
    } catch (e) {
      console.log(e)
    }

    browser.omnibox.onInputEntered.addListener(() => {
      togglePopup()
    })
  }

  setBrowserIcon()
}

init()

const tabHistory = new TabHistory()
const togglePopup = (tab?: chrome.tabs.Tab, windowId?: number) =>
  toggleManagerWindow(tabHistory.onFocusChanged, tab, windowId)
// Instantiation is enough here because the constructor registers listeners.
new TabCountIcon()
const saveWindowLabel = registerWindowLabelActions(browser)
browser.windows.onRemoved.addListener(discardOrphanedGroupFailures)
browser.tabs.onRemoved.addListener(forgetManagerTab)
if (process.env.TARGET_BROWSER === 'chrome') {
  browser.runtime.onConnect.addListener(savePopupGroupRenameOnDisconnect)
}
if (process.env.TARGET_BROWSER === 'firefox') {
  new TreeStyleTabConnection()
}
const actionMap = tabHistory.actionMap

const onMessage = (request, sender, sendResponse) => {
  const { action } = request
  if (
    action === actions.getManagerSearchContext ||
    action === actions.getLastFocusedWindow ||
    action === actions.togglePopup ||
    action === actions.openInNewTab ||
    action === actions.createWindow ||
    action === actions.saveWindowLabel ||
    action === actions.updateWindowVisibility ||
    action === actions.saveWindowLastUsed ||
    action === actions.createTabGroup ||
    action === actions.dismissGroupCreationFailure
  ) {
    if (
      sender.id !== browser.runtime.id ||
      (sender.url && !sender.url.startsWith(browser.runtime.getURL('')))
    )
      return
    const windowId = Number.isInteger(request.windowId)
      ? request.windowId
      : undefined
    if (action === actions.getManagerSearchContext)
      return getManagerSearchContext(sender.tab, windowId)
    if (action === actions.getLastFocusedWindow) return getLastFocusedWindowId()
    if (action === actions.togglePopup) return togglePopup(sender.tab, windowId)
    if (action === actions.openInNewTab) {
      const panel =
        request.panel === 'settings' || request.panel === 'shortcuts'
          ? request.panel
          : undefined
      return openManagerTab(panel, sender.tab, windowId)
    }
    if (action === actions.createWindow) return createWindow(request.tabs)
    if (action === actions.updateWindowVisibility)
      return updateWindowVisibility(browser, request.visibility)
    if (action === actions.saveWindowLastUsed)
      return tabHistory.saveWindowLastUsed(
        request.timestamps,
        request.incognito === true,
        request.prune === true,
      )
    if (action === actions.createTabGroup) return createToolbarTabGroup(request)
    if (action === actions.dismissGroupCreationFailure)
      return dismissToolbarGroupFailure(request)
    return saveWindowLabel?.(request)
  }
  const func = actionMap[action]
  if (func && typeof func === 'function') {
    func(request, sender, sendResponse)
  } else {
    sendResponse(`Unknown action: ${action}`)
  }
}

const onCommand = (action: string, tab?: chrome.tabs.Tab) => {
  if (action === actions.togglePopup) return togglePopup(tab)
  if (action === actions.openInNewTab) return openManagerTab(undefined, tab)
  const func = actionMap[action]
  if (func && typeof func === 'function') {
    func()
  }
}

browser.runtime.onMessage.addListener(onMessage)
browser.commands.onCommand.addListener(onCommand)

const onInstalled = (details: chrome.runtime.InstalledDetails) => {
  if (details.reason === 'install') {
    openManagerTab()
  }
}

browser.runtime.onInstalled.addListener(onInstalled)
