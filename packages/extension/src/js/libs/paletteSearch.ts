import type { PaletteCommand } from 'stores/ActionStore'
import { matchCommandItems } from './commandMatching'
import { t } from './translation'

export const matchPaletteCommands = <T extends PaletteCommand>(
  commands: T[],
  query: string,
  {
    choosingStep,
    selection = false,
    english,
  }: {
    choosingStep: boolean
    selection?: boolean
    english?: ReadonlyMap<string, PaletteCommand>
  },
) =>
  matchCommandItems(
    commands,
    query,
    selection
      ? ['label', 'workspaceLabel', 'aliases', 'detail']
      : [
          'label',
          'selectionLabel',
          'aliases',
          (command) => t(command.section),
          'detail',
        ],
    choosingStep
      ? []
      : selection
        ? ['label', 'workspaceLabel']
        : ['label', 'selectionLabel', 'menuLabel'],
    english && {
      getItem: (command) => english.get(command.id),
      keys: selection
        ? ['label', 'selectionLabel', 'aliases', 'detail']
        : ['label', 'selectionLabel', 'aliases', 'section', 'detail'],
      exactLabelKeys: choosingStep
        ? []
        : selection
          ? ['label', 'selectionLabel']
          : ['label', 'selectionLabel', 'menuLabel'],
    },
  )
