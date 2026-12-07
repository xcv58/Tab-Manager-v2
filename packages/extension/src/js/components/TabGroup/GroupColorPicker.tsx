import React from 'react'
import { useAppTheme } from 'libs/appTheme'
import {
  CHROME_TAB_GROUP_COLOR_ORDER,
  getChromeTabGroupColor,
} from 'libs/chromeTabGroupColors'
import { t } from 'libs/translation'

type Color = chrome.tabGroups.ColorEnum

export default function GroupColorPicker({
  selectedColor,
  onSelect,
  colorsTestId,
  optionTestId,
  disabled,
}: {
  selectedColor?: Color
  onSelect: (color: Color) => void
  colorsTestId?: string
  optionTestId?: (color: Color) => string
  disabled?: boolean
}) {
  const theme = useAppTheme()

  return (
    <div
      className="mt-3 grid grid-cols-9 gap-1"
      data-testid={colorsTestId}
      role="group"
      aria-label={t('Group color')}
    >
      {CHROME_TAB_GROUP_COLOR_ORDER.map((color) => {
        const selected = color === selectedColor
        const colorLabel = t(color)
        return (
          <button
            key={color}
            type="button"
            className="group-color-option relative grid aspect-square w-full place-items-center rounded-full"
            aria-label={colorLabel}
            aria-pressed={selected}
            disabled={disabled}
            style={
              {
                '--group-color-focus': theme.palette.text.primary,
                '--group-color-hover': theme.palette.action.hover,
              } as React.CSSProperties
            }
            onClick={() => onSelect(color)}
            data-testid={optionTestId?.(color)}
            title={colorLabel}
          >
            <span
              className="pointer-events-none relative rounded-full"
              style={{
                width: 20,
                height: 20,
                backgroundColor: getChromeTabGroupColor(color).line,
              }}
            >
              {selected && (
                <span
                  className="absolute rounded-full"
                  style={{
                    inset: 3,
                    border: `2px solid ${theme.palette.background.paper}`,
                  }}
                />
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}
