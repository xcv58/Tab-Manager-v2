import { plural } from 'libs/translation'
import type Tab from 'stores/Tab'

export const getDuplicateDescription = (
  tab: Tab,
  highlightDuplicatedTab: boolean,
) =>
  highlightDuplicatedTab && tab.isDuplicated
    ? plural(tab.duplicatedTabCount, {
        one: '{count} tab shares this page',
        other: '{count} tabs share this page',
      })
    : undefined
