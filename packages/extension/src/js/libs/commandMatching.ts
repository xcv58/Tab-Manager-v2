import {
  getItemValues,
  matchSorter,
  type MatchSorterOptions,
} from 'match-sorter'
import { getTabFileFormatCodes, type TabFileFormat } from './tabExport'
import { normalizeSearchText } from './searchMatching'
import { t } from './translation'

const normalizeWidth = (text: string) => text.normalize('NFKC')
const aliases = (text: string) => text.split(',').map((name) => name.trim())

export const spreadsheetNames = () =>
  aliases(t('spreadsheet, spreadsheets, Excel, Sheets'))

const containsAlias = (query: string, names: string[]) => {
  const text = normalizeSearchText(normalizeWidth(query))
  // Latin aliases need word boundaries. CJK words can touch a particle or verb.
  const words = (value: string) =>
    ` ${value.replace(/[^a-z0-9]+/g, ' ').trim()} `
  const queryWords = words(text)
  return names.some((name) => {
    const term = normalizeSearchText(normalizeWidth(name))
    return (
      term &&
      (/^[a-z]/.test(term)
        ? queryWords.includes(words(term))
        : text.includes(term))
    )
  })
}

export const getPaletteFormatCodes = (query: string): TabFileFormat[] => {
  const codes = getTabFileFormatCodes(query)
  if (codes.length) return codes
  return containsAlias(query, spreadsheetNames()) ? ['tsv'] : []
}

/** Match every word independently, so query order does not change results. */
export const matchCommandItems = <T>(
  items: T[],
  query: string,
  keys: MatchSorterOptions<T>['keys'],
) => {
  const terms = normalizeWidth(query).trim().split(/\s+/).filter(Boolean)
  if (!terms.length) return items
  const normalizedKeys = keys?.map((key) => {
    const getValues = (item: T) => getItemValues(item, key).map(normalizeWidth)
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

export const matchPaletteCommands = <
  T extends { id: string; disabledReason?: string; fileFormat?: TabFileFormat },
>(
  items: T[],
  query: string,
  keys: MatchSorterOptions<T>['keys'],
) => {
  const formats = getPaletteFormatCodes(query)
  if (!formats.length) return matchCommandItems(items, query, keys)

  if (items.some((command) => command.fileFormat)) {
    return items.filter((command) => formats.includes(command.fileFormat))
  }

  const copyId = 'copy-format-selection'
  const exportId = 'export-selection'
  const copy = containsAlias(query, aliases(t('copy, clipboard')))
  const exporting = containsAlias(query, aliases(t('export, download, save')))
  if (copy !== exporting) {
    // Resolve the verb and format independently, including phrases such as
    // CSVでコピー where the code is next to the localized verb.
    const action = items.find(
      (command) => command.id === (copy ? copyId : exportId),
    )
    if (action) return [action]
  }

  const matches = matchCommandItems(items, query, keys)
  const isFormatAction = (command: T) =>
    !command.disabledReason &&
    (command.id === copyId || command.id === exportId)
  return [
    ...matches.filter(isFormatAction),
    ...matches.filter((command) => !isFormatAction(command)),
  ]
}
