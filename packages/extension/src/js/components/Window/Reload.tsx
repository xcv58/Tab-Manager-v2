import React from 'react'
import Tooltip from 'components/ui/Tooltip'
import { RefreshIcon } from 'icons/materialIcons'
import ControlIconButton from 'components/ControlIconButton'
import { useTranslation } from 'components/hooks/useTranslation'

export default ({ reload }) => {
  const { t } = useTranslation()
  const label = t('Reload all tabs')
  return (
    <Tooltip title={label}>
      <ControlIconButton
        onClick={reload}
        controlSize="compact"
        aria-label={label}
      >
        <RefreshIcon fontSize={16} />
      </ControlIconButton>
    </Tooltip>
  )
}
