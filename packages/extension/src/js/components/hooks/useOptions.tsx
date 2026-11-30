import { useStore } from 'components/hooks/useStore'
import { t } from 'libs/translation'

const EMPTY_OPTIONS: never[] = []

export const useOptions = (enabled = true) => {
  const { windowStore, shortcutStore, searchStore, userStore } = useStore()
  if (!enabled) {
    return EMPTY_OPTIONS
  }
  if (searchStore.isCommand) {
    const { shortcuts } = shortcutStore
    return shortcuts
      .map(([shortcut, command, name, hideFromCommand]) => {
        if (
          typeof name !== 'string' ||
          hideFromCommand ||
          !shortcutStore.canRunShortcut(shortcut)
        ) {
          return null
        }
        return {
          name: t(name),
          shortcut,
          command: () => {
            if (shortcutStore.canRunShortcut(shortcut)) command()
          },
        }
      })
      .filter((x) => x)
      .sort((a, b) => a.name.localeCompare(b.name))
  }
  const historyTabs = userStore.searchHistory ? searchStore.historyTabs : []
  return [...windowStore.tabs, ...historyTabs]
}
