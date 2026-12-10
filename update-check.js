// Looks for a newer release once a day. Never touches window; fetch, store and
// clock are passed in. A failure is a warning and "no update", never an error.

export const MANIFEST_URL = 'https://raw.githubusercontent.com/XuehangXu0907/lobby-buddy/main/version.json'
export const UPDATE_KEY = 'lobby-buddy/update-check'
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000
export const FETCH_TIMEOUT_MS = 8000

const VERSION_RE = /^\d+\.\d+\.\d+$/

function parts(version) {
  if (typeof version !== 'string' || !VERSION_RE.test(version)) return null
  return version.split('.').map(Number)
}

// True when latest is a higher x.y.z than current; anything malformed is false.
export function isNewer(latest, current) {
  const a = parts(latest)
  const b = parts(current)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i]
  }
  return false
}

// False when there is no release to show, or the release is already on disk (downloaded by LoL Plugin
// Manager and waiting for a reload).
export function isUpdateStillNeeded(update, downloaded) {
  if (!update || !parts(update.latest)) return false
  return !downloaded || isNewer(update.latest, downloaded)
}

function validResult(data) {
  return (
    data &&
    typeof data === 'object' &&
    parts(data.latest) &&
    typeof data.url === 'string' &&
    /^https:\/\//.test(data.url)
  )
}

async function fetchManifest(fetchFn, timeoutMs) {
  const controller = new AbortController()
  let timer = null
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(new Error('timeout'))
    }, timeoutMs)
  })
  try {
    const res = await Promise.race([fetchFn(MANIFEST_URL, { signal: controller.signal }), timeout])
    if (!res || !res.ok) throw new Error('http ' + (res && res.status))
    return await Promise.race([res.json(), timeout])
  } finally {
    clearTimeout(timer)
  }
}

// { latest, url } when a newer release exists, else null. At most one fetch per
// 24 h: inside that window the stored answer is reused.
export async function checkForUpdate({ fetchFn, store, now = Date.now, current, timeoutMs = FETCH_TIMEOUT_MS }) {
  try {
    let saved = null
    try {
      saved = store ? store.get(UPDATE_KEY) : null
    } catch (e) {
      saved = null
    }
    const time = now()
    let found = null
    if (saved && Number.isFinite(saved.at) && time - saved.at >= 0 && time - saved.at < CHECK_INTERVAL_MS && validResult(saved)) {
      found = { latest: saved.latest, url: saved.url }
    } else {
      const data = await fetchManifest(fetchFn, timeoutMs)
      // The manifest says "version"; the stored answer says "latest".
      const parsed = data && typeof data === 'object' ? { latest: data.version, url: data.url } : null
      if (!validResult(parsed)) throw new Error('bad manifest')
      found = { latest: parsed.latest, url: parsed.url }
      try {
        if (store) store.set(UPDATE_KEY, { at: time, latest: found.latest, url: found.url })
      } catch (e) {
        console.warn('[lobby-buddy] update check save failed', e)
      }
    }
    return isNewer(found.latest, current) ? found : null
  } catch (e) {
    console.warn('[lobby-buddy] update check failed', e && e.message ? e.message : e)
    return null
  }
}
