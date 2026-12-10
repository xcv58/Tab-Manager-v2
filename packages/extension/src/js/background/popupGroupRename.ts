import { browser } from 'libs'
import log from 'libs/log'
import {
  POPUP_GROUP_RENAME_PORT,
  type PopupGroupRenameDraft,
} from 'libs/popupGroupRename'
import { updateTabGroupInBrowser } from 'libs/tabGroupsApi'

export const savePopupGroupRenameOnDisconnect = (port: chrome.runtime.Port) => {
  if (
    port.name !== POPUP_GROUP_RENAME_PORT ||
    port.sender?.id !== browser.runtime.id ||
    port.sender.url !== browser.runtime.getURL('popup.html')
  )
    return

  let draft: PopupGroupRenameDraft | null = null
  port.onMessage.addListener((message: PopupGroupRenameDraft | null) => {
    if (message === null) {
      draft = null
      port.disconnect()
    } else if (
      Number.isInteger(message?.groupId) &&
      message.groupId >= 0 &&
      typeof message.title === 'string'
    ) {
      draft = message
    }
  })
  port.onDisconnect.addListener(() => {
    // The action popup may be destroyed without running its page handlers.
    if (!draft) return
    const { groupId, title } = draft
    draft = null
    void updateTabGroupInBrowser(groupId, { title }).catch((error) => {
      log.warn('Could not save group name after the popup closed', error)
    })
  })
}
