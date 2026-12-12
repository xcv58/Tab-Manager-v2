import { useLayoutEffect, useRef } from 'react'

export function usePaletteListScroll(
  query: string,
  step: string,
  highlightedIndex: number,
  resultKey: string,
) {
  const listRef = useRef<HTMLUListElement>(null)

  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0
  }, [query, step])

  useLayoutEffect(() => {
    const list = listRef.current
    const item = list?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!list || !item) return

    // Reveal the highlighted row after a reset, even when its index is unchanged.
    const revealItem = () => {
      const itemRect = item.getBoundingClientRect()
      const listRect = list.getBoundingClientRect()
      if (itemRect.top < listRect.top || itemRect.height > listRect.height) {
        list.scrollTop += itemRect.top - listRect.top
      } else if (itemRect.bottom > listRect.bottom) {
        list.scrollTop += itemRect.bottom - listRect.bottom
      }
    }
    revealItem()

    // Resizing can change the picker layout without changing the selection.
    if (step !== 'destinations' || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(revealItem)
    observer.observe(list)
    return () => observer.disconnect()
  }, [highlightedIndex, query, step, resultKey])

  return listRef
}
