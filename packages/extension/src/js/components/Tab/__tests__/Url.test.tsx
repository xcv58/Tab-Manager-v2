import React from 'react'
import { act, render } from '@testing-library/react'
import { observable, runInAction } from 'mobx'
import { StoreContext } from 'components/hooks/useStore'
import { ThemeContext } from 'components/hooks/useTheme'
import Url from 'components/Tab/Url'

const props = {
  tab: { url: 'url' },
  getHighlightNode: jest.fn((x) => x),
}

describe('Url', () => {
  it('render correct components', () => {
    const { container, getByText } = render(<Url {...props} />)
    expect(getByText(/url/i)).toBeInTheDocument()
    expect(getByText(/url/i)).toHaveClass(
      'w-full overflow-hidden truncate text-xs',
    )
    expect(container).toMatchSnapshot()
  })

  it('render getHighlightNode(url) as children', () => {
    const getHighlightNode = jest.fn(() => 'test')
    const { container, getByText } = render(
      <Url {...props} getHighlightNode={getHighlightNode} />,
    )
    expect(getByText(/test/i)).toBeInTheDocument()
    expect(container).toMatchSnapshot()
  })

  it.each([
    [false, '#53647c', '#334155'],
    [true, '#c2ccd8', '#d2dbe6'],
  ] as const)(
    'updates a mounted URL when contrast changes (dark=%s)',
    (dark, normal, high) => {
      const userStore = observable({ increaseContrast: false })
      const { getByText } = render(
        <StoreContext.Provider value={{ userStore } as any}>
          <ThemeContext.Provider value={dark}>
            <Url {...props} />
          </ThemeContext.Provider>
        </StoreContext.Provider>,
      )
      const url = getByText('url')
      expect(url).toHaveStyle({ color: normal })
      for (const increaseContrast of [true, false]) {
        act(() => {
          runInAction(() => {
            userStore.increaseContrast = increaseContrast
          })
        })
        expect(url).toHaveStyle({ color: increaseContrast ? high : normal })
      }
    },
  )

  it('renders classic duplicate styling when duplicated is enabled', () => {
    const { getByText } = render(<Url {...props} duplicated />)

    expect(getByText(/url/i)).toHaveStyle({ color: '#991b1b' })
  })
})
