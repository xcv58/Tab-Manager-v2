import React from 'react'
import { render, screen } from '@testing-library/react'
import { StoreContext } from 'components/hooks/useStore'
import { ThemeContext } from 'components/hooks/useTheme'
import DuplicateMarker from '../DuplicateMarker'

const renderMarker = (
  uiPreset: 'modern' | 'classic',
  dark = false,
  increaseContrast = false,
) => {
  const store = {
    userStore: {
      highlightDuplicatedTab: true,
      increaseContrast,
      uiPreset,
    },
  } as any

  render(
    <StoreContext.Provider value={store}>
      <ThemeContext.Provider value={dark}>
        <DuplicateMarker
          tab={
            {
              id: 1,
              isDuplicated: true,
              isFocused: false,
              isSelected: false,
            } as any
          }
        />
      </ThemeContext.Provider>
    </StoreContext.Provider>,
  )
}

describe('DuplicateMarker', () => {
  it.each([
    [false, false, '#991b1b'],
    [false, true, '#991b1b'],
    [true, false, '#ffbb55'],
    [true, true, '#ffbb55'],
  ] as const)(
    'uses the duplicate accent in Modern (dark=%s, contrast=%s)',
    (dark, increaseContrast, color) => {
      renderMarker('modern', dark, increaseContrast)
      expect(screen.getByTestId('tab-duplicate-marker-1')).toHaveStyle({
        opacity: '1',
        backgroundColor: color,
      })
    },
  )

  it('suppresses the duplicate marker in classic mode', () => {
    renderMarker('classic')

    expect(screen.getByTestId('tab-duplicate-marker-1')).toHaveStyle({
      opacity: '0',
    })
  })
})
