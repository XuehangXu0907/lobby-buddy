// The shuffle preview: a small box just below the action row that lists the
// two candidate teams with their ratings, until the user confirms (its own
// CONFIRM button), reshuffles (SHUFFLE again) or discards it (x, Escape).
// DOM glue only: the view comes from index.js; nothing here touches the DOM at
// import time and nothing throws into the client.

import { escapeHtml } from './index.js'
import { t } from './i18n.js'
import { BUTTON_FONT, GEAR_GAP, ROW_HEIGHT } from './action-buttons.js'

export const PREVIEW_ID = 'room-shuffle-preview'
export const PREVIEW_STYLE_ID = 'room-shuffle-preview-style'
export const PREVIEW_CLOSE_ID = 'room-shuffle-preview-close'
export const PREVIEW_CONFIRM_ID = 'room-shuffle-preview-confirm'
// Space between the action row and the box.
export const PREVIEW_GAP = 6
export const TEAM_COLORS = ['#4fa3ff', '#e84057']
export const TONE_COLORS = { high: '#0ac8b9', mid: '#c8aa6e', low: '#e84057' }
const DIM_COLOR = '#a09b8c'

const PREVIEW_CSS = `
#${PREVIEW_ID}{position:fixed;left:0;top:0;display:none;z-index:99999;min-width:220px;padding:8px 26px 8px 10px;
  box-sizing:border-box;transform:translateX(-100%);font-family:${BUTTON_FONT};font-size:13px;color:#a09b8c;
  background:rgba(1,10,19,.94);border:1px solid #785a28;pointer-events:auto;user-select:none}
#${PREVIEW_ID} .rs-pv-team{margin:6px 0 2px;font-weight:700}
#${PREVIEW_ID} .rs-pv-team:first-child{margin-top:0}
#${PREVIEW_ID} .rs-pv-row{display:flex;justify-content:space-between;gap:16px;color:#cdbe91}
#${PREVIEW_ID} .rs-pv-score{font-weight:700;white-space:nowrap}
#${PREVIEW_ID} .rs-pv-note{margin-top:6px;font-size:11px;color:#5b5a56}
#${PREVIEW_CLOSE_ID}{position:absolute;top:2px;right:4px;width:20px;height:20px;margin:0;padding:0;line-height:18px;
  font-family:${BUTTON_FONT};font-size:16px;color:#a09b8c;background:transparent;border:0;cursor:pointer;outline:none}
#${PREVIEW_CLOSE_ID}:hover{color:#f0e6d2}
#${PREVIEW_CONFIRM_ID}{display:block;height:26px;margin:8px 0 0 auto;padding:0 12px;box-sizing:border-box;white-space:nowrap;
  font-family:${BUTTON_FONT};font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1px;cursor:pointer;
  color:#cdbe91;background:#1e2328;border:1px solid #785a28;border-radius:0;outline:none}
#${PREVIEW_CONFIRM_ID}:hover:not(:disabled){color:#f0e6d2;border-color:#c8aa6e;
  background:linear-gradient(#2c333a,#1e2328)}
#${PREVIEW_CONFIRM_ID}:disabled{color:#5c5b57;border-color:#3c3c41;cursor:default}
`

// view: { teams: [{ header, players: [{ name, text, tone }] }], note, confirmDisabled }.
export function buildPreviewHtml(view) {
  const parts = []
  view.teams.forEach((team, i) => {
    parts.push(`<div class="rs-pv-team" style="color:${TEAM_COLORS[i % TEAM_COLORS.length]}">${escapeHtml(team.header)}</div>`)
    for (const p of team.players) {
      const color = p.tone ? TONE_COLORS[p.tone] : DIM_COLOR
      parts.push(
        `<div class="rs-pv-row"><span class="rs-pv-name">${escapeHtml(p.name)}</span>` +
          `<span class="rs-pv-score" style="color:${color}">${escapeHtml(p.text)}</span></div>`
      )
    }
  })
  if (view.note) parts.push(`<div class="rs-pv-note">${escapeHtml(view.note)}</div>`)
  return parts.join('')
}

// onClose() hears closes the user caused (x, Escape) and the ones forced by the
// row hiding; close() itself is silent. onConfirm() hears the Confirm button.
export function startShufflePreview({ doc, onClose, onConfirm, reattach }) {
  const style = doc.createElement('style')
  style.id = PREVIEW_STYLE_ID
  style.textContent = PREVIEW_CSS
  doc.head.appendChild(style)

  const root = doc.createElement('div')
  root.id = PREVIEW_ID
  const content = doc.createElement('div')
  const closeButton = doc.createElement('button')
  closeButton.id = PREVIEW_CLOSE_ID
  closeButton.textContent = '×'
  const confirmButton = doc.createElement('button')
  confirmButton.id = PREVIEW_CONFIRM_ID
  root.appendChild(content)
  root.appendChild(closeButton)
  root.appendChild(confirmButton)
  doc.body.appendChild(root)

  let view = null
  let spot = null
  let written = {}
  const write = (key, value, fn) => {
    if (written[key] === value) return
    written[key] = value
    fn(value)
  }

  const apply = () => {
    try {
      reattach(style, doc.head || doc.body)
      if (reattach(root, doc.body)) written = {}
      const visible = view !== null && spot !== null && spot.anchor === 'invite'
      write('display', visible ? 'block' : 'none', v => (root.style.display = v))
      if (!visible) return
      write('left', spot.left - GEAR_GAP, v => (root.style.left = v + 'px'))
      write('top', spot.top + ROW_HEIGHT + PREVIEW_GAP, v => (root.style.top = v + 'px'))
      write('html', buildPreviewHtml(view), v => (content.innerHTML = v))
      write('closeTitle', t('previewDiscard'), v => (closeButton.title = v))
      write('confirmLabel', t('confirm'), v => (confirmButton.textContent = v))
      write('confirmDisabled', view.confirmDisabled === true, v => (confirmButton.disabled = v))
    } catch (e) {
      console.warn('[room-shuffle] preview failed', e)
    }
  }

  const dismiss = () => {
    if (view === null) return
    view = null
    apply()
    try {
      if (onClose) onClose()
    } catch (e) {
      console.warn('[room-shuffle] preview close failed', e)
    }
  }

  closeButton.addEventListener('click', dismiss)
  confirmButton.addEventListener('click', () => {
    try {
      if (!confirmButton.disabled && view !== null && onConfirm) onConfirm()
    } catch (e) {
      console.warn('[room-shuffle] preview confirm failed', e)
    }
  })
  doc.addEventListener('keydown', event => {
    try {
      if (event && event.key === 'Escape') dismiss()
    } catch (e) {
      console.warn('[room-shuffle] preview key failed', e)
    }
  })

  return {
    root,
    get open() {
      return view !== null
    },
    // Shows the box (or replaces what it shows) for this view.
    show(next) {
      view = next
      apply()
    },
    // Closes without telling onClose (the caller knows).
    close() {
      view = null
      apply()
    },
    // The gear's spot, as for the action row. A row that is not shown closes the box.
    place(next) {
      spot = next && Number.isFinite(next.left) && Number.isFinite(next.top) ? next : null
      if (view !== null && (spot === null || spot.anchor !== 'invite')) dismiss()
      else apply()
    }
  }
}
