// Guard against a leftover room-shuffle copy (the plugin's old name). A friend may
// copy the new folder by hand and keep the old one, which would draw a second gear
// and second buttons. The old copy's elements are hidden at once, and for the first
// minute one warning toast says how to remove it. Never throws.

import { watchDom } from './dom-watch.js'

export const LEGACY_STYLE_ID = 'lobby-buddy-legacy-style'
export const LEGACY_CSS = '[id^="room-shuffle-"]{display:none!important}'
export const LEGACY_WATCH_MS = 60000
export const LEGACY_POLL_MS = 1000

// onOldCopy is called once, when an element of the old copy is first seen.
export function startLegacyGuard({ doc, win, onOldCopy, watchMs = LEGACY_WATCH_MS, pollMs = LEGACY_POLL_MS, now = Date.now }) {
  let timer = null
  let unwatch = () => {}
  let finished = false
  let warned = false
  const stop = () => {
    if (finished) return
    finished = true
    try {
      if (timer !== null && win.clearInterval) win.clearInterval(timer)
      unwatch()
    } catch (e) {
      console.warn('[lobby-buddy] old copy guard stop failed', e)
    }
  }
  try {
    if (!doc.getElementById || !doc.getElementById(LEGACY_STYLE_ID)) {
      const style = doc.createElement('style')
      style.id = LEGACY_STYLE_ID
      style.textContent = LEGACY_CSS
      doc.head.appendChild(style)
    }
  } catch (e) {
    console.warn('[lobby-buddy] old copy style failed', e)
  }
  const check = () => {
    if (finished || warned) return
    try {
      if (!doc.querySelector('[id^="room-shuffle-"]')) return
      warned = true
      onOldCopy()
    } catch (e) {
      console.warn('[lobby-buddy] old copy check failed', e)
    }
  }
  try {
    const started = now()
    timer = win.setInterval(() => {
      check()
      if (warned || now() - started >= watchMs) stop()
    }, pollMs)
    unwatch = watchDom(win, doc, check)
    check()
    if (warned) stop()
  } catch (e) {
    console.warn('[lobby-buddy] old copy guard start failed', e)
  }
  return { check, stop }
}
