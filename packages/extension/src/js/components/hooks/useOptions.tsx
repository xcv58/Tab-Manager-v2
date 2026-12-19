import { useStore } from 'components/hooks/useStore'
import type { CommandOption } from 'components/AutocompleteSearch/filterOptions'
import { t } from 'libs/translation'
import type { HistoryItem } from 'stores/SearchStore'

export type SearchOptions = {
  commands: CommandOption[]
  history: HistoryItem[]
}

const EMPTY_OPTIONS: SearchOptions = { commands: [], history: [] }

export const useOptions = (enabled = true): SearchOptions => {
  const { shortcutStore, searchStore, userStore } = useStore()
  if (!enabled) {
    return EMPTY_OPTIONS
  }
  if (searchStore.isCommand) {
    const { shortcuts } = shortcutStore
    const commands = shortcuts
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
    return { commands, history: [] }
  }
  // The list observes inputMatchedTabs directly, including for empty input.
  return userStore.searchHistory
    ? { commands: [], history: searchStore.historyTabs }
    : EMPTY_OPTIONS
}
