import TabHistory from 'background/TabHistory'
import TabCountIcon from 'background/TabCountIcon'
import TreeStyleTabConnection from 'background/TreeStyleTabConnection'
import { registerWindowLabelActions } from 'background/windowLabels'
import { savePopupGroupRenameOnDisconnect } from 'background/popupGroupRename'
import {
  createToolbarTabGroup,
  discardOrphanedGroupFailures,
  dismissToolbarGroupFailure,
} from 'background/groupCreation'
import actions from 'libs/actions'
import {
  createWindow,
  openFullTabManager,
  openInNewTab,
  openOrTogglePopup,
  browser,
} from 'libs'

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
      openOrTogglePopup()
    })
  }

  setBrowserIcon()
}

init()

const tabHistory = new TabHistory()
// Instantiation is enough here because the constructor registers listeners.
new TabCountIcon()
const saveWindowLabel = registerWindowLabelActions(browser)
browser.windows.onRemoved.addListener(discardOrphanedGroupFailures)
if (process.env.TARGET_BROWSER === 'chrome') {
  browser.runtime.onConnect.addListener(savePopupGroupRenameOnDisconnect)
}
if (process.env.TARGET_BROWSER === 'firefox') {
  new TreeStyleTabConnection()
}
const actionMap = tabHistory.actionMap

const onMessage = (request, sender, sendResponse) => {
  const { action } = request
  if (action === actions.togglePopup) return openOrTogglePopup(sender.tab)
  if (action === actions.openInNewTab)
    return openFullTabManager(undefined, sender.tab)
  if (
    action === actions.createWindow ||
    action === actions.saveWindowLabel ||
    action === actions.createTabGroup ||
    action === actions.dismissGroupCreationFailure
  ) {
    if (
      sender.id !== browser.runtime.id ||
      (sender.url && !sender.url.startsWith(browser.runtime.getURL('')))
    )
      return
    if (action === actions.createWindow) return createWindow(request.tabs)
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
  if (action === actions.togglePopup) return openOrTogglePopup(tab)
  if (action === actions.openInNewTab) return openFullTabManager(undefined, tab)
  const func = actionMap[action]
  if (func && typeof func === 'function') {
    func()
  }
}

browser.runtime.onMessage.addListener(onMessage)
browser.commands.onCommand.addListener(onCommand)

const onInstalled = (details: chrome.runtime.InstalledDetails) => {
  if (details.reason === 'install') {
    openInNewTab()
  }
}

browser.runtime.onInstalled.addListener(onInstalled)
