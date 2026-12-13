import React from 'react'
import { render, screen } from '@testing-library/react'
import { StoreContext } from 'components/hooks/useStore'
import { ThemeContext } from 'components/hooks/useTheme'
import DuplicateMarker from '../DuplicateMarker'

const renderMarker = (
  uiPreset: 'modern' | 'classic',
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
      <ThemeContext.Provider value={false}>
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
    [false, '#64748b'],
    [true, '#53647c'],
  ] as const)(
    'uses a solid marker in Modern light (contrast=%s)',
    (increaseContrast, color) => {
      renderMarker('modern', increaseContrast)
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
