import React from 'react'
import { observer } from 'mobx-react-lite'
import Tooltip from 'components/ui/Tooltip'
import IconButton from 'components/ui/IconButton'
import LightbulbOutline from 'svgIcons/LightbulbOutline'
import LightbulbFull from 'svgIcons/LightbulbFull'
import { useStore } from './hooks/useStore'
import { useTheme } from './hooks/useTheme'
import { t } from 'libs/translation'

export default observer(() => {
  const {
    userStore: { toggleDarkTheme },
  } = useStore()
  const isDarkTheme = useTheme()
  const label = t('Toggle light/dark theme')
  return (
    <Tooltip title={label} placement="left">
      <IconButton
        onClick={() => toggleDarkTheme(isDarkTheme)}
        aria-label={label}
        className="focus:outline-none"
      >
        {isDarkTheme ? <LightbulbFull /> : <LightbulbOutline />}
      </IconButton>
    </Tooltip>
  )
})
