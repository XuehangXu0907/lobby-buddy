// Notices a newer copy of Lobby Buddy on disk. The plugin cannot write files (Pengu Loader gives plugins
// no file access); LoL Plugin Manager updates them in the background while the client keeps running the
// old code. Never touches window: fetch, store and timers are passed in. A failure is a warning, never an error.
import { isNewer } from './update-check.js'

export const DISK_CHECK_MS = 10 * 60 * 1000
export const DISK_FIRST_MS = 5000
// Last result as { version, ok }, written only when it changes (also lets a developer confirm the check
// works by reading Pengu Loader's datastore file).
export const DISK_KEY = 'lobby-buddy/disk-check'

const VERSION_RE = /export const VERSION = '(\d+\.\d+\.\d+)'/

// The x.y.z in index.js source text, else null.
export function readVersion(source) {
  if (typeof source !== 'string') return null
  const match = VERSION_RE.exec(source)
  return match ? match[1] : null
}

// The version in the index.js file on disk, read through Pengu's plugin URL; null on any failure.
// no-store skips the HTTP cache (no query string: the plugin URL is a file path).
export async function diskVersion({ fetchFn, url }) {
  try {
    const res = await fetchFn(url, { cache: 'no-store' })
    if (!res || !res.ok) throw new Error('http ' + (res && res.status))
    return readVersion(await res.text())
  } catch (e) {
    console.warn('[lobby-buddy] disk version check failed', e && e.message ? e.message : e)
    return null
  }
}

// Checks DISK_FIRST_MS after start and then every DISK_CHECK_MS; calls onNewer(version) once for each
// version newer than the running one and than the last one told.
export function startDiskWatch({ fetchFn, url, current, onNewer, store, setTimeoutFn = setTimeout }) {
  let told = current
  let saved = null
  // unref: the timers never keep a process alive (tests, or a client shutting down).
  const schedule = (fn, ms) => {
    const timer = setTimeoutFn(fn, ms)
    if (timer && typeof timer.unref === 'function') timer.unref()
  }
  const save = result => {
    const key = result.version + '|' + result.ok
    if (key === saved) return
    saved = key
    try {
      if (store) store.set(DISK_KEY, result)
    } catch (e) {
      console.warn('[lobby-buddy] disk check save failed', e)
    }
  }
  const tick = async () => {
    try {
      const version = await diskVersion({ fetchFn, url })
      save({ version, ok: version !== null })
      if (version && isNewer(version, told)) {
        told = version
        try {
          onNewer(version)
        } catch (e) {
          console.warn('[lobby-buddy] disk update notice failed', e)
        }
      }
    } finally {
      schedule(tick, DISK_CHECK_MS)
    }
  }
  schedule(tick, DISK_FIRST_MS)
}
