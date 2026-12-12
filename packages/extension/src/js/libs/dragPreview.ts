import { plural, t } from 'libs/translation'
import type { DropPreviewTarget } from 'stores/DragStore'

// Keep the name separate so an ellipsis never removes a translated suffix
// such as Japanese の前 or の後. Split the template before inserting user text.
export const namedDragLabel = (template: string, name: string) => {
  const [prefix, suffix] = template.split(/\{(?:tab|group|window)\}/)
  if (suffix === undefined) return { label: template }
  return {
    label: prefix + name + suffix,
    labelParts: { prefix, name, suffix },
  }
}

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
