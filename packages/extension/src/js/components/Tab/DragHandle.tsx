import React from 'react'
import classNames from 'classnames'
import { DragHandleIcon } from 'icons/materialIcons'
import ControlIconButton from 'components/ControlIconButton'
import { useTranslation } from 'components/hooks/useTranslation'

type Props = {
  className?: string
}

export default ({ className }: Props) => {
  const { t } = useTranslation()
  const label = t('Drag tab')
  return (
    <ControlIconButton
      tabIndex={-1}
      className={classNames(className)}
      controlSize="compact"
      style={{ cursor: 'move' }}
      aria-label={label}
      title={label}
    >
      <DragHandleIcon fontSize={15} />
    </ControlIconButton>
  )
}
