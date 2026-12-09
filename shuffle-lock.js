// The shuffle lock: after a team split was posted to the lobby chat (by anyone),
// nobody may shuffle again for SHUFFLE_LOCK_MS. Pure helpers plus a small
// factory with injected clock and timers; nothing here touches the DOM.

export const SHUFFLE_LOCK_MS = 20000

// When a team post starts the lock, in ms. A post that arrives while we watch
// the chat counts from the moment we saw it. One that was already there when
// the chat was first read counts from the earlier of that moment and its own
// timestamp, so a reload cannot restart the lock and an old post does not lock.
export function postStart({ firstSeen, timestamp, live }) {
  if (live) return firstSeen
  return Number.isFinite(timestamp) ? Math.min(firstSeen, timestamp) : firstSeen
}

// Whole seconds left, rounded up; 0 when unlocked.
export function lockRemaining(lockedUntil, now) {
  if (!Number.isFinite(lockedUntil) || lockedUntil <= now) return 0
  return Math.ceil((lockedUntil - now) / 1000)
}

// now: () => ms; onChange fires when the lock starts, ticks, ends or clears.
// The one-second interval runs only while locked.
export function createShuffleLock({
  now = Date.now,
  onChange = () => {},
  setTick = (fn, ms) => {
    const id = setInterval(fn, ms)
    // Never keep a Node process alive just for the countdown (no-op in the client).
    if (id && typeof id.unref === 'function') id.unref()
    return id
  },
  clearTick = id => clearInterval(id)
} = {}) {
  let lockedUntil = 0
  let timer = null

  function stop() {
    if (timer === null) return
    clearTick(timer)
    timer = null
  }

  function notify() {
    try {
      onChange()
    } catch (e) {
      console.warn('[room-shuffle] shuffle lock change failed', e)
    }
  }

  function tick() {
    if (lockRemaining(lockedUntil, now()) === 0) stop()
    notify()
  }

  function arm() {
    if (timer === null && lockRemaining(lockedUntil, now()) > 0) timer = setTick(tick, 1000)
  }

  return {
    // A team post that started at `start` (ms). Never moves the lock earlier.
    postedAt(start) {
      if (!Number.isFinite(start)) return
      const until = start + SHUFFLE_LOCK_MS
      if (until <= lockedUntil || until <= now()) return
      lockedUntil = until
      arm()
      notify()
    },
    remaining: () => lockRemaining(lockedUntil, now()),
    get locked() {
      return lockRemaining(lockedUntil, now()) > 0
    },
    clear() {
      const was = lockedUntil !== 0
      lockedUntil = 0
      stop()
      if (was) notify()
    },
    get ticking() {
      return timer !== null
    }
  }
}

// Wraps a shuffle so it refuses while the lock holds: returns false (and calls
// onRefused(seconds)) without running it, true after it ran. Every entry point
// must call the wrapped function.
export function guardShuffle(lock, shuffle, onRefused = () => {}) {
  return () => {
    const left = lock.remaining()
    if (left > 0) {
      onRefused(left)
      return false
    }
    shuffle()
    return true
  }
}
