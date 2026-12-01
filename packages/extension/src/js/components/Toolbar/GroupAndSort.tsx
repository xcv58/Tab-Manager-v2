import { t } from 'libs/translation'
import { canMoveTabs } from 'libs/browserCapabilities'
import React from 'react'
import { observer } from 'mobx-react-lite'
import Tooltip from 'components/ui/Tooltip'
import { FilterListIcon } from 'icons/materialIcons'
import IconButton from 'components/ui/IconButton'
import { TOOLTIP_DELAY } from 'libs'
import { useStore } from 'components/hooks/useStore'

const TITLE = 'Gather ungrouped tabs by site across windows, then sort all tabs'

export default observer(() => {
  const { arrangeStore } = useStore()

  const { groupTabs } = arrangeStore
  if (!canMoveTabs) return null
  return (
    <Tooltip title={t(TITLE)} enterDelay={TOOLTIP_DELAY}>
      <div className="flex">
        <IconButton
          onClick={() => groupTabs()}
          className="focus:outline-none"
          aria-label={t(TITLE)}
        >
          <FilterListIcon />
        </IconButton>
      </div>
    </Tooltip>
  )
})
