// Runs a callback at most once per animation frame after the client's DOM
// changes, so our elements follow a screen switch at once instead of waiting
// for the next poll. Changes made only to or inside our own elements are
// ignored, so our writes never feed back into the watcher. Without a
// MutationObserver (tests, old hosts) it does nothing and returns a no-op.

const OURS = '[id^="room-shuffle"],[class^="rs-"],[class*=" rs-"]'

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

export function watchDom(win, doc, fn) {
  const Observer = win && win.MutationObserver
  const root = doc && (doc.body || doc.documentElement)
  if (typeof Observer !== 'function' || !root) return () => {}
  const frame =
    typeof win.requestAnimationFrame === 'function'
      ? cb => win.requestAnimationFrame(cb)
      : cb => win.setTimeout(cb, 16)
  let queued = false
  let stopped = false
  const run = () => {
    queued = false
    if (stopped) return
    try {
      fn()
    } catch (e) {
      console.warn('[room-shuffle] dom watch failed', e)
    }
  }
  let observer
  try {
    observer = new Observer(records => {
      if (queued || stopped) return
      for (const record of records) {
        if (isOurs(record.target)) continue
        if (record.type === 'childList' && onlyOurNodes(record)) continue
        queued = true
        frame(run)
        return
      }
    })
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })
  } catch (e) {
    console.warn('[room-shuffle] dom watch start failed', e)
    return () => {}
  }
  return () => {
    stopped = true
    observer.disconnect()
  }
}
