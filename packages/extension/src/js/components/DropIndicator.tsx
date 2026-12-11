import React from 'react'
import { useAppTheme } from 'libs/appTheme'
import classNames from 'classnames'

type Props = {
  position?: 'before' | 'after' | 'below'
}

export default ({ position = 'before' }: Props) => {
  const theme = useAppTheme()
  return (
    <hr
      className={classNames(
        'pointer-events-none absolute inset-x-0 z-40 m-0 border-0 border-t-2',
        {
          'top-0': position === 'before',
          'bottom-0': position === 'after',
          'top-full': position === 'below',
        },
      )}
      style={{
        borderColor: theme.palette.primary.main,
      }}
    />
  )
}
