import { t } from 'libs/translation'

type TabLabel = {
  title?: string
  titleUnavailable?: boolean
}

export const MAX_WINDOW_LABEL_LENGTH = 48
export const WINDOW_LABEL_STORAGE_PREFIX = 'windowLabel:'
export const DISMISS_WINDOW_LABEL_EDITOR = 'dismiss-window-label-editor'
export const windowLabelStorageKey = (windowId: number) =>
  `${WINDOW_LABEL_STORAGE_PREFIX}${windowId}`

export const normalizeWindowLabel = (value: unknown) =>
  typeof value === 'string'
    ? value.trim().slice(0, MAX_WINDOW_LABEL_LENGTH)
    : ''

export const getTabLabel = (tab?: TabLabel, translate = t) =>
  tab?.titleUnavailable ? translate('Untitled tab') : tab?.title

export const getWindowLabel = (
  win?: { label?: string; tabs?: Array<TabLabel & { active?: boolean }> },
  translate = t,
) =>
  win?.label ||
  getTabLabel(
    win?.tabs?.find((tab) => tab.active),
    translate,
  ) ||
  getTabLabel(win?.tabs?.[0], translate) ||
  translate('Empty window')
