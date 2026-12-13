import React from 'react'
import { CopyTextIcon } from 'icons/actionIcons'

export default function TabTitle({
  children,
  showDuplicateIcon,
}: {
  children: React.ReactNode
  showDuplicateIcon: boolean
}) {
  if (!showDuplicateIcon)
    return (
      <div className="w-full min-w-0 overflow-hidden truncate">{children}</div>
    )

  return (
    <div
      className="flex w-full min-w-0 items-center"
      style={{ columnGap: '0.375em' }}
    >
      <div className="min-w-0 truncate">{children}</div>
      <CopyTextIcon
        data-testid="classic-duplicate-icon"
        className="pointer-events-none shrink-0"
        fontSize="1em"
      />
    </div>
  )
}
