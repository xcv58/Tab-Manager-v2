import { matchCommandItems } from '../commandMatching'

const commands = [
  { label: 'Sort tabs within each window', aliases: 'arrange' },
  { label: 'Move selected tabs', aliases: 'window group destination' },
  { label: 'Open Settings', aliases: 'preferences' },
]

it('matches command words in any order', () => {
  const keys = ['label', 'aliases']
  expect(matchCommandItems(commands, 'sort window', keys)).toEqual([
    commands[0],
  ])
  expect(matchCommandItems(commands, 'window sort', keys)).toEqual(
    matchCommandItems(commands, 'sort window', keys),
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

it('preserves original order for blank queries and matching labels', () => {
  expect(matchCommandItems(commands, '  ', ['label'])).toBe(commands)
  const tied = [{ label: 'Move tabs' }, { label: 'Move tabs' }]
  expect(matchCommandItems(tied, 'move', ['label'])).toEqual(tied)
})

it('puts the exact localized command ahead of partial matches', () => {
  const commands = [
    { label: 'Cerrar · 2 pestañas seleccionadas' },
    { label: 'Cerrar esta pestaña' },
    { label: 'Cerrar duplicados de esta pestaña' },
  ]
  expect(
    matchCommandItems(commands, ' CERRAR ESTA PESTAÑA ', ['label'], ['label']),
  ).toEqual([commands[1], commands[0], commands[2]])
})

it('puts exact English names ahead of partial matches and after exact localized names', () => {
  const localized = [
    { label: 'After help', english: 'Help and shortcuts' },
    { label: 'Ayuda', english: 'Help' },
    { label: 'Help', english: 'Keyboard shortcut help' },
    { label: 'Preferencias', english: 'Help settings' },
  ]
  expect(
    matchCommandItems(localized, 'Help', ['label'], ['label'], {
      getItem: (item) => ({ label: item.english }),
      keys: ['label'],
      exactLabelKeys: ['label'],
    }),
  ).toEqual([localized[2], localized[1], localized[0], localized[3]])
})

it('prioritizes exact menu names over partial and alias matches', () => {
  const commands = [
    { label: '关闭此窗口中其他 9 个标签页', aliases: '关闭此窗口' },
    { label: '关闭此窗口 · 10 个标签页', menuLabel: '关闭此窗口' },
    { label: '关闭此窗口 · 3 个标签页', menuLabel: '关闭此窗口' },
  ]
  expect(
    matchCommandItems(
      commands,
      '关闭此窗口',
      ['label', 'aliases'],
      ['label', 'menuLabel'],
    ),
  ).toEqual([commands[1], commands[2], commands[0]])
})

it('matches displayed labels with their original punctuation', () => {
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

it('finds a command label containing format and operation words', () => {
  const edit = { id: 'edit-group', label: 'Edit group “Download CSV”' }
  expect(
    matchCommandItems([...fileCommands, edit], 'edit group “Download CSV”', [
      'label',
      'aliases',
    ]),
  ).toEqual([edit])
})

it('includes matches on aliases and labels together', () => {
  const group = { label: 'AI tools', aliases: 'Azul' }
  const window = { label: 'Azul' }
  expect(
    matchCommandItems([group, window], 'Azul', ['label', 'aliases']),
  ).toEqual([group, window])
})

it('keeps all matching destinations regardless of exact names and availability', () => {
  const items = [
    { label: 'AI tools' },
    { label: 'AI tools', disabledReason: 'Already in group' },
    { label: 'AI tools window' },
  ]
  expect(matchCommandItems(items, 'AI tools', ['label'])).toEqual(items)
})

it.each([
  ['Resume', 'Résumé'],
  ['QA1', 'QA①'],
  ['Budget "Q1"', 'Budget “Q1”'],
  ["Team's tabs", 'Team’s tabs'],
  ['Edit group "Download CSV"', 'Edit group “Download CSV”'],
])('distinguishes %s from %s', (plain, styled) => {
  const items = [{ label: styled }, { label: plain }]
  expect(matchCommandItems(items, plain, ['label'])).toEqual([items[1]])
  expect(matchCommandItems(items, styled.normalize('NFD'), ['label'])).toEqual([
    items[0],
  ])
})
