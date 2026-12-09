// The shuffle preview: a small box just below the action row that lists the
// two candidate teams side by side with their ratings, until the user confirms (its own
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
export const TEAM_COLORS = ['#0ac8b9', '#e84057']
export const TONE_COLORS = { high: '#0ac8b9', mid: '#c8aa6e', low: '#e84057' }
const DIM_COLOR = '#a09b8c'
const BODY_FONT = 'var(--font-body, "LoL Body", sans-serif)'
const LINE = 'rgba(120,90,40,.45)'

const PREVIEW_CSS = `
#${PREVIEW_ID}{position:fixed;left:0;top:0;display:none;z-index:99999;min-width:380px;padding:0;box-sizing:border-box;
  transform:translateX(-100%);font-family:${BODY_FONT};font-size:12px;color:#a09b8c;border-radius:0;
  background:linear-gradient(180deg,#0a1428 0%,#010a13 100%);border:1px solid #785a28;
  box-shadow:0 0 0 1px rgba(1,10,19,.9),0 8px 24px rgba(0,0,0,.7);pointer-events:auto;user-select:none}
#${PREVIEW_ID}::before{content:"";position:absolute;left:0;right:0;top:0;height:1px;
  background:linear-gradient(90deg,transparent,#c8aa6e,transparent)}
#${PREVIEW_ID} .rs-pv-body{display:grid;grid-template-columns:1fr 1px 1fr}
#${PREVIEW_ID} .rs-pv-divider{background:rgba(120,90,40,.5)}
#${PREVIEW_ID} .rs-pv-col{padding:12px 14px 10px;min-width:0}
#${PREVIEW_ID} .rs-pv-head{display:flex;justify-content:space-between;align-items:baseline;padding-bottom:5px;
  margin-bottom:6px;border-bottom:1px solid ${LINE}}
#${PREVIEW_ID} .rs-pv-col:last-child .rs-pv-head{margin-right:16px}
#${PREVIEW_ID} .rs-pv-team{font-family:${BUTTON_FONT};font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1px}
#${PREVIEW_ID} .rs-pv-avglabel{margin-right:4px;font-size:10px;color:#5b5a56}
#${PREVIEW_ID} .rs-pv-avgnum{font-family:${BUTTON_FONT};font-size:15px;font-weight:700}
#${PREVIEW_ID} .rs-pv-row{display:flex;justify-content:space-between;gap:12px;line-height:22px}
#${PREVIEW_ID} .rs-pv-name{color:#f0e6d2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:150px}
#${PREVIEW_ID} .rs-pv-score{font-family:${BUTTON_FONT};font-size:13px;font-weight:700;white-space:nowrap}
#${PREVIEW_ID} .rs-pv-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 14px;
  border-top:1px solid ${LINE};background:rgba(1,10,19,.6)}
#${PREVIEW_ID} .rs-pv-note{font-size:11px;color:#a09b8c;max-width:230px}
#${PREVIEW_CLOSE_ID}{position:absolute;top:2px;right:4px;width:22px;height:22px;margin:0;padding:0;line-height:22px;text-align:center;
  font-family:${BUTTON_FONT};font-size:14px;color:#a09b8c;background:transparent;border:0;cursor:pointer;outline:none}
#${PREVIEW_CLOSE_ID}:hover{color:#f0e6d2}
#${PREVIEW_CONFIRM_ID}{flex:none;height:28px;margin:0;padding:0 18px;box-sizing:border-box;white-space:nowrap;
  font-family:${BUTTON_FONT};font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1px;cursor:pointer;
  color:#cdbe91;background:linear-gradient(180deg,#1e2328,#141a1f);border:1px solid #c8aa6e;border-radius:0;outline:none}
#${PREVIEW_CONFIRM_ID}:hover:not(:disabled){color:#f0e6d2;border-color:#f0e6d2;box-shadow:0 0 8px rgba(200,170,110,.35)}
#${PREVIEW_CONFIRM_ID}:disabled{color:#5b5a56;border-color:#3c3c41;cursor:default}
`

const row = (name, text, color) =>
  `<div class="rs-pv-row"><span class="rs-pv-name">${escapeHtml(name)}</span>` +
  `<span class="rs-pv-score" style="color:${color}">${escapeHtml(text)}</span></div>`

function buildColumn(team, i) {
  const avg =
    team.avg !== null && team.avg !== undefined
      ? `<span class="rs-pv-avg"><span class="rs-pv-avglabel">${escapeHtml(t('teamAvg'))}</span>` +
        `<span class="rs-pv-avgnum" style="color:${TONE_COLORS[team.avgTone] || DIM_COLOR}">${escapeHtml(team.avg)}</span></span>`
      : ''
  const rows = team.players.length
    ? team.players.map(p => row(p.name, p.text, p.tone ? TONE_COLORS[p.tone] : DIM_COLOR)).join('')
    : row('—', '', DIM_COLOR)
  return (
    `<div class="rs-pv-col"><div class="rs-pv-head">` +
    `<span class="rs-pv-team" style="color:${TEAM_COLORS[i % TEAM_COLORS.length]}">${escapeHtml(team.label)}</span>${avg}</div>${rows}</div>`
  )
}

// The two teams side by side. view: { teams: [{ label, avg, avgTone, players:
// [{ name, text, tone }] }], note, confirmDisabled }; the note and the buttons
// are separate elements below.
export function buildPreviewHtml(view) {
  return `<div class="rs-pv-body">${view.teams.map(buildColumn).join('<div class="rs-pv-divider"></div>')}</div>`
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
  const foot = doc.createElement('div')
  foot.className = 'rs-pv-foot'
  const note = doc.createElement('div')
  note.className = 'rs-pv-note'
  const confirmButton = doc.createElement('button')
  confirmButton.id = PREVIEW_CONFIRM_ID
  foot.appendChild(note)
  foot.appendChild(confirmButton)
  root.appendChild(content)
  root.appendChild(closeButton)
  root.appendChild(foot)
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
      write('note', view.note || '', v => (note.textContent = v))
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
