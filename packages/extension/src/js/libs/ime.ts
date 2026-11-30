export const isImeKey = (event: Event) =>
  ('isComposing' in event && event.isComposing === true) ||
  ('keyCode' in event && event.keyCode === 229)
