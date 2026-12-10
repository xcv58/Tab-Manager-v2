import { browser } from 'libs'
import log from 'libs/log'

export const POPUP_GROUP_RENAME_PORT = 'popup-group-rename'

export type PopupGroupRenameDraft = {
  groupId: number
  title: string
}

export const createPopupGroupRenameDraft = (groupId: number) => {
  let title: string | null = null
  let port: chrome.runtime.Port | null = null
  let keepAlive: number | undefined

  const sendDraft = () => {
    if (title === null) return

    try {
      if (!port) {
        const connection = browser.runtime.connect({
          name: POPUP_GROUP_RENAME_PORT,
        })
        port = connection
        connection.onDisconnect.addListener(() => {
          // Chrome exposes connection errors only while this listener runs.
          void browser.runtime.lastError
          if (port === connection) port = null
        })
      }
      port.postMessage({ groupId, title } satisfies PopupGroupRenameDraft)
    } catch (error) {
      port = null
      log.debug('Could not send popup group rename draft', error)
    }
  }

  return {
    set(nextTitle: string) {
      title = nextTitle
      sendDraft()
      // An idle port alone does not keep the Chrome background worker alive.
      keepAlive ??= window.setInterval(sendDraft, 20_000)
    },
    clear() {
      title = null
      window.clearInterval(keepAlive)
      keepAlive = undefined
      const connection = port
      port = null
      try {
        // Let the background clear the draft before disconnecting the port.
        connection?.postMessage(null)
      } catch (error) {
        log.debug('Could not clear popup group rename draft', error)
      }
    },
  }
}
