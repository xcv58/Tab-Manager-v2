import {
  getItemValues,
  matchSorter,
  type MatchSorterOptions,
} from 'match-sorter'

const normalizeSearchText = (text: string) =>
  text.normalize('NFKC').replace(/[“”]/g, '"').replace(/[‘’]/g, "'")

/** Match every word independently, so query order does not change results. */
export const matchCommandItems = <T>(
  items: T[],
  query: string,
  keys: MatchSorterOptions<T>['keys'],
) => {
  const terms = normalizeSearchText(query).trim().split(/\s+/).filter(Boolean)
  if (!terms.length) return items
  const normalizedKeys = keys?.map((key) => {
    const getValues = (item: T) =>
      getItemValues(item, key).map(normalizeSearchText)
    return typeof key === 'object' ? { ...key, key: getValues } : getValues
  })
  const ranks = terms.map(
    (term) =>
      new Map(
        matchSorter(items, term, {
          keys: normalizedKeys,
          baseSort: (a, b) => a.index - b.index,
        }).map((item, index) => [item, index]),
      ),
  )
  // Stable ties retain the command/section order supplied by the store.
  return items
    .filter((item) => ranks.every((rank) => rank.has(item)))
    .sort(
      (a, b) =>
        ranks.reduce((sum, rank) => sum + rank.get(a)!, 0) -
        ranks.reduce((sum, rank) => sum + rank.get(b)!, 0),
    )
}

const normalizeLabel = (text: string) =>
  text.normalize('NFC').toLowerCase().trim()

export const matchPaletteCommands = <
  T extends { label: string; disabledReason?: string },
>(
  items: T[],
  query: string,
  keys: MatchSorterOptions<T>['keys'],
): { items: T[]; autoHighlight: boolean } => {
  const label = normalizeLabel(query)
  if (!label) return { items, autoHighlight: false }

  const exact = items.filter(
    (command) => normalizeLabel(command.label) === label,
  )
  if (exact.some((command) => !command.disabledReason)) {
    return { items: exact, autoHighlight: exact.length === 1 }
  }

  // Disabled exact matches can explain why an action is unavailable, but
  // they should not hide suggestions or select a different action.
  const suggestions = matchCommandItems(items, query, keys)
  return {
    items: [...new Set([...exact, ...suggestions])],
    autoHighlight: false,
  }
}
