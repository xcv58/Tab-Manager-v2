import { plural } from './translation'

export const getTabSelectionLabel = (
  count: number,
  allSelected: boolean,
  matching: boolean,
  translatePlural = plural,
) =>
  translatePlural(
    count,
    allSelected
      ? matching
        ? {
            one: 'Deselect all {count} matching tab',
            other: 'Deselect all {count} matching tabs',
          }
        : {
            one: 'Deselect all {count} tab',
            other: 'Deselect all {count} tabs',
          }
      : matching
        ? {
            one: 'Select all {count} matching tab',
            other: 'Select all {count} matching tabs',
          }
        : {
            one: 'Select all {count} tab',
            other: 'Select all {count} tabs',
          },
  )
