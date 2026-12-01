import { useSyncExternalStore } from 'react'
import { getTranslation, subscribeTranslation } from 'libs/translation'

export const useTranslation = () =>
  useSyncExternalStore(subscribeTranslation, getTranslation)
