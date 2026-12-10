// Settings button and popover. The button floats over the client (appended to
// document.body, never inside the client's navigation) and opens a small popover
// with the plugin's switches. Pure helpers are exported for tests; the DOM glue
// runs only from startSettingsButton and never throws into the client.

import { escapeHtml, clampPosition, reattach } from './index.js'
import { t, onLanguageChange } from './i18n.js'
import { ACTIONS_ID } from './action-buttons.js'
import { LANGUAGE_CHOICES } from './settings.js'
import { watchDom } from './dom-watch.js'
import { isUpdateStillNeeded } from './update-check.js'

export const BUTTON_ID = 'lobby-buddy-settings'
export const POPOVER_ID = 'lobby-buddy-settings-pop'
// 32 px with a 20 px gear: at the client's 150 % scale the gear lands on whole pixels
// and sits centred (28/18 put it half a pixel up-left).
const BUTTON_SIZE = 32
// Our own gear drawing (8 teeth, round hole), filled with a gold gradient
// in the client's hextech colours.
export const BUTTON_SVG =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">' +
  '<defs><linearGradient id="rs-gear-gold" x1="0" y1="0" x2="0" y2="1">' +
  '<stop offset="0" stop-color="#f0e6d2"/><stop offset=".45" stop-color="#c8aa6e"/>' +
  '<stop offset="1" stop-color="#785a28"/></linearGradient></defs>' +
  '<path fill="url(#rs-gear-gold)" fill-rule="evenodd" d="' +
  'M10.04 3.83L10.54 1.10L13.46 1.10L13.96 3.83L16.39 4.84L18.67 3.26L20.74 5.33L19.16 7.61' +
  'L20.17 10.04L22.90 10.54L22.90 13.46L20.17 13.96L19.16 16.39L20.74 18.67L18.67 20.74L16.39 19.16' +
  'L13.96 20.17L13.46 22.90L10.54 22.90L10.04 20.17L7.61 19.16L5.33 20.74L3.26 18.67L4.84 16.39' +
  'L3.83 13.96L1.10 13.46L1.10 10.54L3.83 10.04L4.84 7.61L3.26 5.33L5.33 3.26L7.61 4.84Z' +
  'M15.4 12a3.4 3.4 0 1 0 -6.8 0a3.4 3.4 0 1 0 6.8 0Z"/></svg>'
const POLL_MS = 500
// A missing anchor must stay missing this long before the gear hides (one bad frame
// while the client re-renders must not close the popovers).
export const ANCHOR_GONE_MS = 250
// Anchors the button can be pinned to, in order: the first one really shown wins.
// spot(rect, size) turns the measured rect into the button's { left, top }.
// pick(el) optionally chooses the element whose rect is measured (default: el).
const TOP_BAR_ICON_OFFSET = 48
export const FLAT_CLASS = 'rs-flat'
const ANCHORS = [
  {
    name: 'invite',
    selector: '.custom-lobby-show .custom-game-invite-button-container',
    spot: (rect, size) => inviteSpot(rect, size, 16)
  },
  {
    name: 'normal',
    selector: '.parties-view .lobby-header-buttons-container',
    spot: (rect, size) => inviteSpot(rect, size, 0)
  },
  {
    name: 'topBar',
    selector: '.right-nav-menu lol-uikit-navigation-item',
    pick: item => (item.querySelector && item.querySelector('.menu-item-icon-wrapper')) || item,
    spot: topBarSpot,
    // Flat like the top bar's own icons: no dark disc or ring, the icons' colour.
    look: FLAT_CLASS
  }
]
const OWN_UI_SELECTOR = '#' + BUTTON_ID + ', #' + POPOVER_ID + ', #' + ACTIONS_ID

export const SETTING_ITEMS = [
  { key: 'showRatings', labelKey: 'setShowRatings' },
  { key: 'balance', labelKey: 'setBalance' },
  { key: 'autoSwitch', labelKey: 'setAutoSwitch' },
  { key: 'autoAccept', labelKey: 'setAutoAccept' },
  { key: 'declineAfterAccept', labelKey: 'setDeclineAfterAccept' },
  { key: 'benchNoCooldown', labelKey: 'setBenchNoCooldown' }
]

// The client's body font; the popover does not inherit it.
export const POPOVER_FONT = 'var(--font-body, "LoL Body", sans-serif)'
// Language names are always written in their own language.
const LANGUAGE_NAMES = { en: 'English', 'zh-Hans': '简体中文', 'zh-Hant': '繁體中文', ko: '한국어' }

// Pinned spot: just left of an anchor row (gap apart), vertically centred on it. Null when the rect is missing or empty.
export function inviteSpot(rect, size, gap = 16) {
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null
  if (!Number.isFinite(rect.left) || !Number.isFinite(rect.top)) return null
  return {
    left: Math.round(rect.left - gap - size),
    top: Math.round(rect.top + (rect.height - size) / 2)
  }
}

// Top bar spot: one icon slot (48 px) left of the first icon's centre, vertically centred on it.
export function topBarSpot(rect, size) {
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null
  if (!Number.isFinite(rect.left) || !Number.isFinite(rect.top)) return null
  return {
    left: Math.round(rect.left + rect.width / 2 - TOP_BAR_ICON_OFFSET - size / 2),
    top: Math.round(rect.top + rect.height / 2 - size / 2)
  }
}

// The first anchor (INVITE row in a custom lobby, round header buttons in a
// normal lobby, first top bar icon) that is really shown: non-empty and not covered by another
// client screen (our own button and popover do not count as covering).
// Returns { name, rect, spot, look } (name: 'invite' | 'normal' | 'topBar'; look: a class for the button, or null) or null. Never throws.
export function measureAnchor(doc, win) {
  for (const { name, selector, pick, spot, look = null } of ANCHORS) {
    try {
      const container = doc.querySelector(selector)
      const rect = rectOf(container && pick ? pick(container) : container)
      if (!rect || !(rect.width > 0) || !(rect.height > 0)) continue
      if (typeof doc.elementFromPoint === 'function') {
        const hit = doc.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
        if (!hit) continue
        const inside = typeof container.contains === 'function' && container.contains(hit)
        const own = typeof hit.closest === 'function' && hit.closest(OWN_UI_SELECTOR)
        if (!inside && !own) continue
      }
      return { name, rect, spot, look }
    } catch (e) {
      // Try the next anchor.
    }
  }
  return null
}

// update: { latest, url } when a newer release exists; its part of the version line is a link.
// downloaded: a newer version already on disk; the version line offers Reload and drops the update link
// that version covers.
export function buildSettingsHtml(values, version, update, downloaded) {
  const rows = SETTING_ITEMS.map(({ key, labelKey }) =>
    `<label class="rs-set-row"><input type="checkbox" data-key="${key}"${values[key] ? ' checked' : ''}>` +
    `<span>${escapeHtml(t(labelKey))}</span></label>`
  ).join('')
  const reload = downloaded
    ? ` · <a class="rs-set-reload" href="#">${escapeHtml(t('reloadLink', { v: downloaded }))}</a>`
    : ''
  const link = isUpdateStillNeeded(update, downloaded)
    ? ` · <a class="rs-set-upd" href="${escapeHtml(update.url)}" data-url="${escapeHtml(update.url)}">${escapeHtml(t('updateAvailable', { v: update.latest }))}</a>`
    : ''
  const chosen = LANGUAGE_CHOICES.includes(values.language) ? values.language : 'auto'
  const options = LANGUAGE_CHOICES.map(code => {
    const label = code === 'auto' ? t('langAuto') : LANGUAGE_NAMES[code]
    return `<option value="${code}"${code === chosen ? ' selected' : ''}>${escapeHtml(label)}</option>`
  }).join('')
  const language =
    `<label class="rs-set-lang"><span>${escapeHtml(t('setLanguage'))}</span>` +
    `<select data-key="language">${options}</select></label>`
  return rows + language + `<div class="rs-set-ver">v${escapeHtml(version)}${reload}${link}</div>`
}

const SETTINGS_CSS = `
#${BUTTON_ID}{position:fixed;left:0;top:0;width:${BUTTON_SIZE}px;height:${BUTTON_SIZE}px;z-index:99999;
  display:flex;align-items:center;justify-content:center;box-sizing:border-box;cursor:pointer;
  line-height:1;border-radius:50%;border:2px solid #c8aa6e;
  background:radial-gradient(circle at 50% 35%,#1e2328 0,#010a13 75%);
  box-shadow:inset 0 0 0 1px #463714,0 0 4px rgba(0,0,0,.85);
  transition:border-color .15s,box-shadow .15s;user-select:none;pointer-events:auto}
#${BUTTON_ID}:hover{border-color:#f0e6d2;
  box-shadow:inset 0 0 0 1px #785a28,0 0 8px rgba(200,170,110,.7)}
#${BUTTON_ID}:hover svg{filter:brightness(1.25)}
#${BUTTON_ID} svg{display:block;pointer-events:none}
#${BUTTON_ID}.${FLAT_CLASS},#${BUTTON_ID}.${FLAT_CLASS}:hover{border-color:transparent;background:transparent;box-shadow:none}
#${BUTTON_ID}.${FLAT_CLASS} svg{width:24px;height:24px}
#${BUTTON_ID}.${FLAT_CLASS} svg path{fill:#cdbe91;transition:fill .15s}
#${BUTTON_ID}.${FLAT_CLASS}:hover svg{filter:none}
#${BUTTON_ID}.${FLAT_CLASS}:hover svg path{fill:#f0e6d2}
#${POPOVER_ID}{position:fixed;z-index:99999;min-width:170px;padding:8px 10px;box-sizing:border-box;
  font-family:${POPOVER_FONT};font-size:13px;color:#a09b8c;background:rgba(1,10,19,.94);border:1px solid #785a28;
  pointer-events:auto}
#${POPOVER_ID} .rs-set-row{display:flex;align-items:center;gap:8px;margin:5px 0;cursor:pointer;color:#a09b8c;
  transition:color .15s}
#${POPOVER_ID} .rs-set-row:hover{color:#f0e6d2}
#${POPOVER_ID} .rs-set-row input{-webkit-appearance:none;appearance:none;flex:none;width:9px;height:9px;
  margin:0 3px;box-sizing:border-box;border:1px solid #785a28;border-radius:0;background:transparent;
  transform:rotate(45deg);cursor:pointer;outline:none;transition:border-color .15s,background-color .15s}
#${POPOVER_ID} .rs-set-row:hover input{border-color:#c8aa6e}
#${POPOVER_ID} .rs-set-row input:checked{border-color:#f0e6d2;background:#c8aa6e}
#${POPOVER_ID} .rs-set-row input:focus-visible{box-shadow:0 0 0 1px #f0e6d2}
#${POPOVER_ID} .rs-set-row input:checked + span{color:#f0e6d2}
#${POPOVER_ID} .rs-set-lang{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:8px 0 5px;
  color:#a09b8c}
#${POPOVER_ID} select{height:20px;margin:0;padding:0 2px;box-sizing:border-box;font-family:${POPOVER_FONT};font-size:12px;
  color:#cdbe91;background:#010a13;border:1px solid #785a28;border-radius:0;outline:none;cursor:pointer}
#${POPOVER_ID} select:hover,#${POPOVER_ID} select:focus{border-color:#c8aa6e}
#${POPOVER_ID} select option{background:#010a13;color:#cdbe91}
#${POPOVER_ID} .rs-set-ver{margin-top:6px;text-align:right;color:#5b5a56;font-size:10px}
#${POPOVER_ID} .rs-set-upd{color:#c8aa6e;text-decoration:underline;cursor:pointer}
`

function rectOf(el) {
  return el && el.getBoundingClientRect ? el.getBoundingClientRect() : null
}

// onPlace({ left, top, size, anchor }) hears where the gear sits after every layout
// (anchor: 'invite' | 'normal' | 'topBar'). When no anchor is shown (for example on
// the game loading screen) the gear is hidden and onPlace(null) is called.
export function startSettingsButton({ settings, doc, win, version, getUpdate, getDownloaded, onReload, onPlace }) {
  try {
    const style = doc.createElement('style')
    style.id = 'lobby-buddy-settings-style'
    style.textContent = SETTINGS_CSS
    doc.head.appendChild(style)

    const button = doc.createElement('div')
    button.id = BUTTON_ID
    button.title = t('settingsTitle')
    button.innerHTML = BUTTON_SVG
    doc.body.appendChild(button)

    let pop = null
    let pollTimer = null
    let pressed = false
    let hidden = false
    // The spot last written to the button; an unchanged spot is not written again.
    let placed = null
    // The last real anchor result and when the anchor was first seen missing.
    let lastSpot = null
    let missingSince = null
    let goneTimer = null

    const view = () => ({ width: win.innerWidth, height: win.innerHeight })
    const place = spot => {
      const p = clampPosition(spot, view(), { width: BUTTON_SIZE, height: 0 })
      if (placed && placed.left === p.left && placed.top === p.top) return false
      placed = p
      button.style.left = p.left + 'px'
      button.style.top = p.top + 'px'
      return true
    }
    const setHidden = value => {
      if (hidden === value) return
      hidden = value
      button.style.display = value ? 'none' : ''
    }

    const closePop = () => {
      if (pop) pop.remove()
      pop = null
    }
    const positionPop = () => {
      if (!pop) return
      const v = view()
      const rect = rectOf(button) || { left: 0, bottom: BUTTON_SIZE }
      const width = pop.offsetWidth || 190
      const height = pop.offsetHeight || 0
      const left = Math.min(Math.max(0, rect.left), Math.max(0, v.width - width))
      const top = Math.min(Math.max(0, rect.bottom + 4), Math.max(0, v.height - height))
      pop.style.left = left + 'px'
      pop.style.top = top + 'px'
    }
    const fillPop = () => {
      const values = {}
      for (const { key } of SETTING_ITEMS) values[key] = settings.get(key)
      values.language = settings.get('language')
      pop.innerHTML = buildSettingsHtml(values, version, getUpdate ? getUpdate() : null, getDownloaded ? getDownloaded() : null)
    }
    // The client language arrived or changed: relabel the button and an open popover.
    onLanguageChange(() => {
      try {
        button.title = t('settingsTitle')
        if (pop) {
          fillPop()
          positionPop()
        }
      } catch (e) {
        console.warn('[lobby-buddy] settings relabel failed', e)
      }
    })
    const openPop = () => {
      closePop()
      pop = doc.createElement('div')
      pop.id = POPOVER_ID
      fillPop()
      pop.addEventListener('change', event => {
        try {
          const key = event.target && event.target.dataset && event.target.dataset.key
          if (key === 'language') settings.set(key, event.target.value)
          else if (key) settings.set(key, event.target.checked === true)
        } catch (e) {
          console.warn('[lobby-buddy] settings change failed', e)
        }
      })
      pop.addEventListener('click', event => {
        try {
          const reload = event.target && event.target.closest && event.target.closest('.rs-set-reload')
          if (reload) {
            if (event.preventDefault) event.preventDefault()
            if (onReload) onReload()
            return
          }
          const link = event.target && event.target.closest && event.target.closest('.rs-set-upd')
          const url = link && link.getAttribute('data-url')
          if (!url) return
          if (event.preventDefault) event.preventDefault()
          win.open(url, '_blank')
        } catch (e) {
          console.warn('[lobby-buddy] update link failed', e)
        }
      })
      doc.body.appendChild(pop)
      positionPop()
    }

    // The client may swap our elements for dead copies: put the originals back
    // and close a popover that was detached.
    const keepAttached = () => {
      reattach(style, doc.head)
      if (reattach(button, doc.body)) placed = null
      if (pop && !pop.isConnected) {
        for (const other of Array.from(doc.querySelectorAll('[id="' + POPOVER_ID + '"]'))) other.remove()
        closePop()
      }
    }
    // Re-attaches what the client swapped out and places the button at the
    // anchor's spot, clamped to the view (hidden with no anchor); returns whether it moved.
    const layout = () => {
      keepAttached()
      let anchor = measureAnchor(doc, win)
      let invite = anchor ? anchor.spot(anchor.rect, BUTTON_SIZE) : null
      if (invite) {
        lastSpot = { anchor, invite }
        missingSince = null
      } else if (lastSpot) {
        // Keep the last spot until the anchor has been missing for ANCHOR_GONE_MS.
        const now = Date.now()
        if (missingSince === null) missingSince = now
        const left = ANCHOR_GONE_MS - (now - missingSince)
        if (left > 0) {
          ;({ anchor, invite } = lastSpot)
          if (goneTimer === null && typeof win.setTimeout === 'function') {
            goneTimer = win.setTimeout(() => {
              goneTimer = null
              pollTick()
            }, left + 1)
          }
        } else {
          lastSpot = null
          missingSince = null
        }
      }
      let moved = false
      if (invite) {
        setHidden(false)
        const flat = anchor.look === FLAT_CLASS
        if (button.classList.contains(FLAT_CLASS) !== flat) button.classList.toggle(FLAT_CLASS, flat)
        moved = place(invite)
      } else {
        setHidden(true)
        closePop()
      }
      if (onPlace) {
        try {
          onPlace(invite ? { left: placed.left, top: placed.top, size: BUTTON_SIZE, anchor: anchor.name } : null)
        } catch (e) {
          console.warn('[lobby-buddy] place listener failed', e)
        }
      }
      if (pollTimer === null) pollTimer = win.setInterval(pollTick, POLL_MS)
      return moved
    }
    const safeLayout = () => {
      try {
        layout()
        positionPop()
      } catch (e) {
        console.warn('[lobby-buddy] settings button layout failed', e)
      }
    }
    // Every POLL_MS: keep our elements attached and the spot inside the view
    // (the client swaps elements for copies).
    const pollTick = () => {
      try {
        if (layout()) positionPop()
      } catch (e) {
        console.warn('[lobby-buddy] settings button layout failed', e)
      }
    }

    button.addEventListener('mousedown', event => {
      try {
        if (event.button !== 0) return
        pressed = true
        event.preventDefault()
      } catch (e) {
        console.warn('[lobby-buddy] settings button press failed', e)
      }
    })
    win.addEventListener('mouseup', () => {
      if (!pressed) return
      pressed = false
      try {
        if (pop) closePop()
        else openPop()
      } catch (e) {
        console.warn('[lobby-buddy] settings button release failed', e)
      }
    })
    doc.addEventListener('mousedown', event => {
      try {
        const target = event.target
        if (!pop || !target || !target.closest) return
        if (target.closest('#' + POPOVER_ID) || target.closest('#' + BUTTON_ID)) return
        closePop()
      } catch (e) {
        console.warn('[lobby-buddy] settings popover close failed', e)
      }
    }, true)
    win.addEventListener('resize', safeLayout)

    safeLayout()
    // Show, hide and move with the client's screens at once (the gear, and
    // through onPlace the buttons, preview and search); the poll stays as a fallback.
    watchDom(win, doc, pollTick)
  } catch (e) {
    console.warn('[lobby-buddy] settings button failed', e)
  }
}
