import { t } from 'libs/translation'

type TabLabel = {
  title?: string
  titleUnavailable?: boolean
}

export const getTabLabel = (tab?: TabLabel, translate = t) =>
  tab?.titleUnavailable ? translate('Untitled tab') : tab?.title

// Browser windows have no user-visible names. Identify them by the active tab,
// consistently across destinations, search results and tab details.
export const getWindowLabel = (
  win?: { tabs?: Array<TabLabel & { active?: boolean }> },
  translate = t,
) =>
  getTabLabel(
    win?.tabs?.find((tab) => tab.active),
    translate,
  ) ||
  getTabLabel(win?.tabs?.[0], translate) ||
  translate('Empty window')
