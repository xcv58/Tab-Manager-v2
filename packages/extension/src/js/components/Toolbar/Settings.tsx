import React from 'react'
import { observer } from 'mobx-react-lite'
import { SettingsSharpIcon } from 'icons/materialIcons'
import IconButton from 'components/ui/IconButton'
import Tooltip from 'components/ui/Tooltip'
import { TOOLTIP_DELAY } from 'libs'
import { useStore } from 'components/hooks/useStore'
import { t } from 'libs/translation'

export default observer(() => {
  const { userStore } = useStore()
  const title = t('Settings')
  return (
    <Tooltip title={title} enterDelay={TOOLTIP_DELAY}>
      <div className="flex">
        <IconButton
          onClick={() => userStore.openDialog()}
          className="focus:outline-none"
          aria-label={title}
        >
          <SettingsSharpIcon />
        </IconButton>
      </div>
    </Tooltip>
  )
})
