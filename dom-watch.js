// Runs callbacks at most once per animation frame after the client's DOM
// changes, so our elements follow a screen switch at once instead of waiting
// for the next poll. Changes made only to or inside our own elements are
// ignored, so our writes never feed back into the watcher. All subscribers of
// a window share one MutationObserver and run in the same frame; it
// disconnects when the last one leaves. Without a MutationObserver (tests, old
// hosts) it does nothing and returns a no-op.

const OURS = '[id^="lobby-buddy"],[id^="room-shuffle"],[class^="rs-"],[class*=" rs-"]'

const elementOf = node => (node && node.nodeType === 1 ? node : node ? node.parentElement : null)

function isOurs(node) {
  const el = elementOf(node)
  return Boolean(el && el.closest && el.closest(OURS))
}

// A childList record whose added and removed nodes are all ours.
function onlyOurNodes(record) {
  const nodes = [...(record.addedNodes || []), ...(record.removedNodes || [])]
  return nodes.length > 0 && nodes.every(n => n && n.nodeType === 1 && n.matches && n.matches(OURS))
}

const hubs = new WeakMap()

function createHub(win, root) {
  const Observer = win.MutationObserver
  const frame =
    typeof win.requestAnimationFrame === 'function'
      ? cb => win.requestAnimationFrame(cb)
      : cb => win.setTimeout(cb, 16)
  const subscribers = new Set()
  let queued = false
  const run = () => {
    queued = false
    for (const fn of [...subscribers]) {
      if (!subscribers.has(fn)) continue
      try {
        fn()
      } catch (e) {
        console.warn('[lobby-buddy] dom watch failed', e)
      }
    }
  }
  const observer = new Observer(records => {
    if (queued || subscribers.size === 0) return
    for (const record of records) {
      if (isOurs(record.target)) continue
      if (record.type === 'childList' && onlyOurNodes(record)) continue
      queued = true
      frame(run)
      return
    }
  })
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })
  return { subscribers, observer }
}

// Subscribes fn; returns the unsubscribe function. Never throws.
export function watchDom(win, doc, fn) {
  const Observer = win && win.MutationObserver
  const root = doc && (doc.body || doc.documentElement)
  if (typeof Observer !== 'function' || !root) return () => {}
  let hub = hubs.get(win)
  if (!hub) {
    try {
      hub = createHub(win, root)
    } catch (e) {
      console.warn('[lobby-buddy] dom watch start failed', e)
      return () => {}
    }
    hubs.set(win, hub)
  }
  // Each call has its own entry and unsubscribe.
  const entry = () => fn()
  hub.subscribers.add(entry)
  let active = true
  return () => {
    if (!active) return
    active = false
    hub.subscribers.delete(entry)
    if (hub.subscribers.size === 0) {
      hub.observer.disconnect()
      if (hubs.get(win) === hub) hubs.delete(win)
    }
  }
}
