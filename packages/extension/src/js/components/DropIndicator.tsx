import React from 'react'
import { useAppTheme } from 'libs/appTheme'
import classNames from 'classnames'

type Props = {
  position?: 'before' | 'after' | 'below'
  betweenRows?: boolean
}

export default ({ position = 'before', betweenRows = false }: Props) => {
  const theme = useAppTheme()
  return (
    <hr
      className={classNames(
        'pointer-events-none z-40 border-0 border-t-2',
        betweenRows
          ? 'relative'
          : classNames('absolute inset-x-0 m-0', {
              'top-0': position === 'before',
              'bottom-0': position === 'after',
              'top-full': position === 'below',
            }),
      )}
      style={{
        borderColor: theme.palette.primary.main,
        marginTop: betweenRows && position === 'before' ? -2 : undefined,
        marginBottom: betweenRows && position === 'after' ? -2 : undefined,
      }}
    />
  )
}
