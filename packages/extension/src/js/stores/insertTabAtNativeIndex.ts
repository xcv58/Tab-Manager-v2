// Safari can omit pinned tabs from a window while keeping their native slots.
// The tab objects passed here must be owned by the caller.
export function insertTabAtNativeIndex<T extends { index: number }>(
  tabs: T[],
  tab: T,
) {
  let position = tabs.length
  while (position > 0 && tabs[position - 1].index >= tab.index) {
    tabs[position - 1].index++
    position--
  }
  tabs.splice(position, 0, tab)
}
