import { matchCommandItems, matchPaletteCommands } from '../commandMatching'

const commands = [
  { label: 'Sort tabs across windows', aliases: 'arrange' },
  { label: 'Move selected tabs', aliases: 'window group destination' },
  { label: 'Open Settings', aliases: 'preferences' },
]

it('matches command words in any order with the same ranking', () => {
  const keys = ['label', 'aliases']
  expect(matchCommandItems(commands, 'sort windows', keys)).toEqual([
    commands[0],
  ])
  expect(matchCommandItems(commands, 'windows sort', keys)).toEqual(
    matchCommandItems(commands, 'sort windows', keys),
  )
})

it('matches across labels and aliases, requiring every word', () => {
  expect(
    matchCommandItems(commands, 'move group', ['label', 'aliases']),
  ).toEqual([commands[1]])
  expect(
    matchCommandItems(commands, 'settings group', ['label', 'aliases']),
  ).toEqual([])
})

it('preserves original order for blank queries and equal ranks', () => {
  expect(matchCommandItems(commands, '  ', ['label'])).toBe(commands)
  const tied = [{ label: 'Move tabs' }, { label: 'Move tabs' }]
  expect(matchCommandItems(tied, 'move', ['label'])).toEqual(tied)
})

it('matches displayed labels with compatibility punctuation', () => {
  const items = [
    { label: 'Move selected tabs to…' },
    { label: '复制网址（以逗号分隔）' },
  ]
  for (const item of items) {
    expect(matchCommandItems(items, item.label, ['label'])).toEqual([item])
  }
})

const fileCommands = [
  { id: 'copy-format-selection', label: 'Copy as…', aliases: 'copy csv' },
  { id: 'export-selection', label: 'Export…', aliases: 'download save csv' },
]

it('prioritizes an exact command label containing format and operation words', () => {
  const edit = { id: 'edit-group', label: 'Edit group “Download CSV”' }
  expect(
    matchPaletteCommands([...fileCommands, edit], 'edit group “Download CSV”', [
      'label',
      'aliases',
    ]),
  ).toEqual({ items: [edit], autoHighlight: true })
})

it.each(['export CSV', 'copy CSV', 'CSV', ''])(
  'lists matches without choosing a command for %s',
  (query) => {
    expect(
      matchPaletteCommands(fileCommands, query, ['label', 'aliases'])
        .autoHighlight,
    ).toBe(false)
  },
)

it('prefers an exact destination name to a group alias', () => {
  const group = { label: 'AI tools', aliases: 'Azul' }
  const window = { label: 'Azul' }
  expect(
    matchPaletteCommands([group, window], 'Azul', ['label', 'aliases']),
  ).toEqual({
    items: [window],
    autoHighlight: true,
  })
})

it('leaves identical labels unselected', () => {
  const items = [{ label: 'Work' }, { label: 'Work' }]
  expect(matchPaletteCommands(items, 'Work', ['label'])).toEqual({
    items,
    autoHighlight: false,
  })
})

it('keeps suggestions when every exact result is disabled', () => {
  const disabled = { label: 'AI tools', disabledReason: 'Already in group' }
  const available = { label: 'AI tools window' }
  expect(
    matchPaletteCommands([disabled, available], 'AI tools', ['label']),
  ).toEqual({ items: [disabled, available], autoHighlight: false })
})

it('does not choose between identical labels when one is disabled', () => {
  const items = [
    { label: 'Work', disabledReason: 'Already in group' },
    { label: 'Work' },
  ]
  expect(matchPaletteCommands(items, 'Work', ['label'])).toEqual({
    items,
    autoHighlight: false,
  })
})

it.each([
  ['Resume', 'Résumé'],
  ['QA1', 'QA①'],
  ['Budget "Q1"', 'Budget “Q1”'],
  ["Team's tabs", 'Team’s tabs'],
  ['Edit group "Download CSV"', 'Edit group “Download CSV”'],
])('suggests %s and %s separately', (plain, styled) => {
  const suggestion = { label: styled }
  const exact = { label: plain }
  expect(matchPaletteCommands([suggestion], plain, ['label'])).toEqual({
    items: [suggestion],
    autoHighlight: false,
  })
  expect(matchPaletteCommands([suggestion, exact], plain, ['label'])).toEqual({
    items: [exact],
    autoHighlight: true,
  })
  expect(
    matchPaletteCommands([suggestion, exact], styled.normalize('NFD'), [
      'label',
    ]),
  ).toEqual({
    items: [suggestion],
    autoHighlight: true,
  })
})
