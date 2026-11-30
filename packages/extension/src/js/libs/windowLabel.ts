import { t } from 'libs/translation'

type TabLabel = {
  title?: string
  titleUnavailable?: boolean
}

export const getTabLabel = (tab?: TabLabel) =>
  tab?.titleUnavailable ? t('Untitled tab') : tab?.title

// Browser windows have no user-visible names. Identify them by the active tab,
// consistently across destinations, search results and tab details.
export const getWindowLabel = (win?: {
  tabs?: Array<TabLabel & { active?: boolean }>
}) =>
  getTabLabel(win?.tabs?.find((tab) => tab.active)) ||
  getTabLabel(win?.tabs?.[0]) ||
  t('Empty window')
