import { t } from 'libs/translation'
import { canMoveTabs } from 'libs/browserCapabilities'
import React from 'react'
import { observer } from 'mobx-react-lite'
import Tooltip from 'components/ui/Tooltip'
import { SortIcon } from 'icons/materialIcons'
import { useStore } from 'components/hooks/useStore'
import { WinProps } from 'components/types'
import ControlIconButton from 'components/ControlIconButton'

export default observer((props: WinProps) => {
  const { arrangeStore } = useStore()
  const { id } = props.win
  const { sortTabs } = arrangeStore
  if (!canMoveTabs) return null
  return (
    <Tooltip title={t('Sort tabs')}>
      <ControlIconButton
        onClick={() => sortTabs(id)}
        controlSize="compact"
        aria-label={t('Sort tabs')}
      >
        <SortIcon fontSize={16} />
      </ControlIconButton>
    </Tooltip>
  )
})
