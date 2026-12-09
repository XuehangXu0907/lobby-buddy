// Plugin settings kept as one object in Pengu's DataStore (or in memory).
// Never touches window; the store is passed in.

export const SETTINGS_KEY = 'room-shuffle/settings'

export const SETTING_DEFAULTS = {
  balance: true,
  // Ratings, KDA and play style on the lobby banners, rows and team headers.
  showRatings: true,
  autoSwitch: false,
  autoAccept: false,
  declineAfterAccept: false,
  benchNoCooldown: false,
  // 'auto' follows the client's locale.
  language: 'auto'
}

export const LANGUAGE_CHOICES = ['auto', 'en', 'zh-Hans', 'zh-Hant']

export function createSettings(store) {
  let values = { ...SETTING_DEFAULTS }
  try {
    const saved = store && store.get(SETTINGS_KEY)
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) values = { ...values, ...saved }
    if (!LANGUAGE_CHOICES.includes(values.language)) values.language = 'auto'
  } catch (e) {
    console.warn('[room-shuffle] settings read failed', e)
  }
  const listeners = []

  return {
    get: key => values[key],
    set(key, value) {
      if (key === 'language' && !LANGUAGE_CHOICES.includes(value)) value = 'auto'
      values = { ...values, [key]: value }
      try {
        if (store) store.set(SETTINGS_KEY, values)
      } catch (e) {
        console.warn('[room-shuffle] settings save failed', e)
      }
      for (const fn of listeners) {
        try {
          fn(key, value)
        } catch (e) {
          console.warn('[room-shuffle] settings listener failed', e)
        }
      }
    },
    onChange: fn => {
      listeners.push(fn)
    }
  }
}
