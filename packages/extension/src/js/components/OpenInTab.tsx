import React from 'react'
import Tooltip from 'components/ui/Tooltip'
import { OpenInBrowserIcon } from 'icons/materialIcons'
import IconButton from 'components/ui/IconButton'
import { openInNewTab } from 'libs'
import { useTranslation } from './hooks/useTranslation'

export default () => {
  const { t } = useTranslation()
  const label = t('Open in new tab')
  return (
    <Tooltip title={label} placement="left">
      <IconButton
        aria-label={label}
        onClick={openInNewTab}
        className="focus:outline-none"
      >
        <OpenInBrowserIcon />
      </IconButton>
    </Tooltip>
  )
}
