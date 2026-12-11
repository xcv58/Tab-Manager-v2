import { plural, t } from 'libs/translation'
import type { DropPreviewTarget } from 'stores/DragStore'

export const getDragPreviewLabel = (
  count: number,
  activeTargetId: string | symbol | null,
  target: DropPreviewTarget | null,
) => {
  const countText = plural(count, { one: '{count} tab', other: '{count} tabs' })
  if (!target || target.targetId !== activeTargetId) {
    return countText
  }
  if (target.blockedHint) return t(target.blockedHint)
  if (target.label) return target.label
  if (target.destination === 'tree' || target.destination === 'tab')
    return countText
  return t(
    target.destination === 'new-window'
      ? 'Move {tabs} to new window'
      : target.destination === 'beginning'
        ? 'Move {tabs} to beginning'
        : 'Move {tabs} to end',
    { tabs: countText },
  )
}
