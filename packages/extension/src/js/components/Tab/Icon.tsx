import { t } from 'libs/translation'
import React from 'react'
import classNames from 'classnames'
import { observer } from 'mobx-react-lite'
import Checkbox from 'components/ui/Checkbox'
import IconButton from 'components/ui/IconButton'
import { useStore } from 'components/hooks/useStore'
import { TabProps } from 'components/types'
import { DEFAULT_CONTROL_SIZE } from 'libs/layoutMetrics'
import TabIconImage from './TabIconImage'

const ARIA_LABEL = 'Toggle select'
const CONTROL_SLOT_CLASS =
  'group relative flex h-10 w-10 shrink-0 items-center justify-center'
const CONTROL_LAYER_CLASS =
  'absolute inset-0 flex items-center justify-center transition-opacity duration-150'

export const Icon = observer((props: TabProps) => {
  const { userStore } = useStore()
  const { disableSequentialFocus } = props
  const { focus, select, isSelected, bulkSelect } = props.tab
  const [selectionControlFocused, setSelectionControlFocused] =
    React.useState(false)
  const focusInnerControl = () => {
    focus({
      origin: 'keyboard',
      reveal: false,
      moveDomFocus: false,
    })
  }
  const checkbox = (
    <Checkbox
      checked={isSelected}
      aria-label={t(ARIA_LABEL)}
      tabIndex={disableSequentialFocus ? -1 : undefined}
      onFocus={() => {
        setSelectionControlFocused(true)
        focusInnerControl()
      }}
      onBlur={() => setSelectionControlFocused(false)}
      onClick={(e) => {
        if (process.env.TARGET_BROWSER === 'firefox') {
          if (e.altKey) {
            return props.tab.selectTabsInSameContainer()
          }
        }
        if (isSelected || !e.shiftKey) {
          select()
        } else {
          bulkSelect()
        }
      }}
    />
  )
  if (!userStore.showTabIcon) {
    return (
      <div
        className={CONTROL_SLOT_CLASS}
        style={{ width: DEFAULT_CONTROL_SIZE, height: DEFAULT_CONTROL_SIZE }}
      >
        {checkbox}
      </div>
    )
  }
  return (
    <div
      className={CONTROL_SLOT_CLASS}
      style={{ width: DEFAULT_CONTROL_SIZE, height: DEFAULT_CONTROL_SIZE }}
    >
      <div
        className={classNames(CONTROL_LAYER_CLASS, {
          'pointer-events-none opacity-0':
            isSelected || selectionControlFocused,
          'opacity-100 group-hover:pointer-events-none group-hover:opacity-0':
            !isSelected && !selectionControlFocused,
        })}
      >
        <IconButton
          aria-label={t(ARIA_LABEL)}
          tabIndex={-1}
          className="focus:outline-none focus:ring"
          onClick={() => select()}
          onFocus={focusInnerControl}
        >
          <TabIconImage tab={props.tab} faked={props.preview} />
        </IconButton>
      </div>
      <div
        className={classNames(CONTROL_LAYER_CLASS, {
          'opacity-100 pointer-events-auto':
            isSelected || selectionControlFocused,
          'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100':
            !isSelected && !selectionControlFocused,
        })}
      >
        {checkbox}
      </div>
    </div>
  )
})

// Search rows use non-interactive icon controls, but still show live icons.
export default observer((props: TabProps & { liveIcon?: boolean }) => {
  const { faked, tab, disableSequentialFocus, liveIcon, preview } = props
  if (!faked) {
    return (
      <Icon
        tab={tab}
        preview={preview}
        disableSequentialFocus={disableSequentialFocus}
      />
    )
  }
  return (
    <div
      className={CONTROL_SLOT_CLASS}
      style={{ width: DEFAULT_CONTROL_SIZE, height: DEFAULT_CONTROL_SIZE }}
    >
      <IconButton
        disabled
        aria-label={t(ARIA_LABEL)}
        className="focus:outline-none focus:ring"
      >
        <TabIconImage tab={tab} faked={!liveIcon} />
      </IconButton>
    </div>
  )
})
