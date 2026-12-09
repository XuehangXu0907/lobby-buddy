// The Find popup: a search box you paste a Riot ID into, with that player's
// rating, KDA and play style below it, and an Invite button. The client's own
// invite search sometimes misses players (copied Riot IDs carry invisible
// marks), so this looks the player up by exact Riot ID. parseRiotId,
// lookupPlayer, invitePlayer and the views are pure or take a fetchFn;
// startPlayerSearch is the DOM glue and touches nothing at import time.

import { escapeHtml } from './index.js'
import { t } from './i18n.js'
import { BUTTON_FONT, GEAR_GAP, ROW_HEIGHT } from './action-buttons.js'
import { PREVIEW_GAP, TONE_COLORS } from './shuffle-preview.js'
import { badgeView } from './lobby-badges.js'

export const SEARCH_ID = 'room-shuffle-search'
export const SEARCH_STYLE_ID = 'room-shuffle-search-style'
export const SEARCH_INPUT_ID = 'room-shuffle-search-input'
export const SEARCH_INLINE_ID = 'room-shuffle-search-inline'
export const SEARCH_INLINE_INPUT_ID = 'room-shuffle-search-inline-input'
export const SEARCH_CLOSE_ID = 'room-shuffle-search-close'
export const SEARCH_INVITE_ID = 'room-shuffle-search-invite'
// Quiet time after the last keystroke before the search runs.
export const SEARCH_DEBOUNCE_MS = 500
// The inline box in the normal lobby's header: size and the gap to the gear.
export const INLINE_WIDTH = 220
export const INLINE_HEIGHT = 28
export const INLINE_GAP = 10
const MAGNIFIER =
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path fill-rule="evenodd" ' +
  'd="M6.5 1a5.5 5.5 0 1 0 3.3 9.9l3.9 3.9 1.1-1.1-3.9-3.9A5.5 5.5 0 0 0 6.5 1zm0 1.5a4 4 0 1 1 0 8 4 4 0 0 1 0-8z"/></svg>'
const DIM_COLOR = '#a09b8c'
const ERROR_COLOR = '#e84057'
const BODY_FONT = 'var(--font-body, "LoL Body", sans-serif)'
const LINE = 'rgba(120,90,40,.45)'

// Zero-width and bidirectional marks, and the byte order mark.
const INVISIBLE = /[​-‏‪-‮⁠-⁩﻿]/g

// No-break, en/em/thin and other fixed-width spaces, narrow and medium mathematical spaces, ideographic space.
const ODD_SPACES = /[  -   　]/g

// { gameName, tagLine } from pasted text, or null when it is not Name#TAG.
export function parseRiotId(text) {
  const clean = String(text == null ? '' : text)
    .replace(INVISIBLE, '')
    .replace(/＃/g, '#')
    .replace(ODD_SPACES, ' ')
    .trim()
  const at = clean.lastIndexOf('#')
  if (at < 0) return null
  const gameName = clean.slice(0, at).replace(/ {2,}/g, ' ').trim()
  const tagLine = clean.slice(at + 1).trim()
  return gameName && tagLine ? { gameName, tagLine } : null
}

async function readJson(response) {
  return response.json()
}

// { puuid, summonerId, gameName, tagLine, level } or null when the Riot ID
// does not exist. Any other failure throws.
export async function lookupPlayer(fetchFn, { gameName, tagLine }) {
  const alias = await fetchFn(
    `/lol-summoner/v1/alias/lookup?gameName=${encodeURIComponent(gameName)}&tagLine=${encodeURIComponent(tagLine)}`
  )
  if (alias.status === 404) return null
  if (!alias.ok) throw new Error('alias lookup status ' + alias.status)
  const found = await readJson(alias)
  if (!found || !found.puuid) return null
  const response = await fetchFn(`/lol-summoner/v2/summoners/puuid/${found.puuid}`)
  if (!response.ok) throw new Error('summoner status ' + response.status)
  const summoner = (await readJson(response)) || {}
  const aliasName = found.alias || {}
  return {
    puuid: found.puuid,
    summonerId: summoner.summonerId,
    gameName: summoner.gameName || aliasName.gameName || gameName,
    tagLine: summoner.tagLine || aliasName.tagLine || tagLine,
    level: summoner.summonerLevel
  }
}

// Invites one summoner to the current lobby; throws on a non-2xx answer.
export async function invitePlayer(fetchFn, summonerId) {
  const response = await fetchFn('/lol-lobby/v2/lobby/invitations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([{ toSummonerId: summonerId }])
  })
  if (!response.ok) throw new Error('invite status ' + response.status)
}

const dim = text => `<span class="rs-ps-dim">${escapeHtml(text)}</span>`
const sep = '<span class="rs-ps-sep">·</span>'

function foundHtml(player, info, typeOf) {
  const view = badgeView(info, { typeOf })
  const level = Number.isFinite(player.level) ? `<span class="rs-ps-level">${escapeHtml(t('findLevel', { n: player.level }))}</span>` : ''
  let line2
  if (view.label) {
    const tone = TONE_COLORS[view.tone] || DIM_COLOR
    line2 =
      `<span class="rs-ps-label">${escapeHtml(view.label)}</span>` +
      `<span class="rs-ps-num" style="color:${tone}">${escapeHtml(view.text)}</span>`
    if (view.note) line2 += `<span class="rs-ps-note">${escapeHtml(view.note)}</span>`
    for (const part of view.parts) {
      line2 += sep + '<span class="rs-ps-part">'
      if (part.label) line2 += escapeHtml(part.label) + ' '
      line2 += `<span class="rs-ps-val">${escapeHtml(part.value)}</span></span>`
    }
    const count = info && info.rating ? info.rating.count : undefined
    if (Number.isFinite(count)) line2 += sep + `<span class="rs-ps-part">${escapeHtml(t('findGames', { n: count }))}</span>`
  } else {
    line2 = dim(view.text)
  }
  return (
    `<div class="rs-ps-line1"><span class="rs-ps-who"><span class="rs-ps-name">${escapeHtml(player.gameName)}</span>` +
    `<span class="rs-ps-tag">#${escapeHtml(player.tagLine)}</span></span>${level}</div>` +
    `<div class="rs-ps-line2">${line2}</div>`
  )
}

// The status area for a search state { phase, player }; info is the player's
// ratings entry, typeOf(championId) the loaded attack type.
export function buildSearchHtml(search, { info, typeOf } = {}) {
  const phase = search ? search.phase : 'idle'
  if (phase === 'found' && search.player) return foundHtml(search.player, info, typeOf)
  if (phase === 'needTag') return dim(t('findNeedTag'))
  if (phase === 'searching') return dim(t('findSearching'))
  if (phase === 'notFound') return `<span class="rs-ps-error">${escapeHtml(t('findNotFound'))}</span>`
  if (phase === 'failed') return `<span class="rs-ps-error">${escapeHtml(t('findFailed'))}</span>`
  return dim(t('findHint'))
}

// What the popup shows: { html, invite: { label, disabled, show } } (show: a player was found). flags: inLobby
// (the player is already a member), invited (this session invited them),
// inviting (the request is running).
export function buildSearchView(search, { info, typeOf, inLobby = false, invited = false, inviting = false } = {}) {
  const found = Boolean(search) && search.phase === 'found' && Boolean(search.player)
  let invite = { label: t('invite'), disabled: true, show: found }
  if (found) {
    // A member of the lobby outranks a pending invite (they accepted).
    if (inLobby) invite = { label: t('findInLobby'), disabled: true, show: true }
    else if (invited) invite = { label: t('findInvited'), disabled: true, show: true }
    else invite = { label: t('invite'), disabled: Boolean(inviting), show: true }
  }
  return { html: buildSearchHtml(search, { info, typeOf }), invite }
}

const SEARCH_CSS = `
#${SEARCH_ID}{position:fixed;left:0;top:0;display:none;z-index:99999;width:340px;padding:0;box-sizing:border-box;
  transform:translateX(-100%);font-family:${BODY_FONT};font-size:12px;color:#a09b8c;border-radius:0;
  background:linear-gradient(180deg,#0a1428 0%,#010a13 100%);border:1px solid #785a28;
  box-shadow:0 0 0 1px rgba(1,10,19,.9),0 8px 24px rgba(0,0,0,.7);pointer-events:auto}
#${SEARCH_ID}::before{content:"";position:absolute;left:0;right:0;top:0;height:1px;
  background:linear-gradient(90deg,transparent,#c8aa6e,transparent)}
#${SEARCH_ID} .rs-ps-top{padding:10px 12px}
#${SEARCH_INPUT_ID}{display:block;width:calc(100% - 26px);height:28px;margin:0;padding:0 8px;box-sizing:border-box;
  font-family:${BODY_FONT};font-size:12px;color:#f0e6d2;background:#010a13;border:1px solid #785a28;border-radius:0;outline:none;
  user-select:text}
#${SEARCH_INPUT_ID}:focus{border-color:#c8aa6e}
#${SEARCH_INPUT_ID}::placeholder{color:#5b5a56}
#${SEARCH_ID} .rs-ps-row{display:flex;align-items:center;gap:12px}
#${SEARCH_ID} .rs-ps-result{flex:1;min-width:0;min-height:32px;display:flex;flex-direction:column;justify-content:center;
  font-size:11px;user-select:none}
#${SEARCH_ID} .rs-ps-dim{font-size:11px;color:#a09b8c}
#${SEARCH_ID} .rs-ps-error{font-size:11px;color:${ERROR_COLOR}}
#${SEARCH_ID} .rs-ps-line1{display:flex;align-items:baseline;gap:8px;min-width:0}
#${SEARCH_ID} .rs-ps-who{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#${SEARCH_ID} .rs-ps-name{font-size:13px;font-weight:600;color:#f0e6d2}
#${SEARCH_ID} .rs-ps-tag{font-size:13px;color:#a09b8c}
#${SEARCH_ID} .rs-ps-level{flex:none;font-size:11px;color:#a09b8c}
#${SEARCH_ID} .rs-ps-line2{display:flex;align-items:baseline;flex-wrap:wrap;margin-top:4px;font-size:11px;color:#a09b8c}
#${SEARCH_ID} .rs-ps-label{margin-right:4px;font-size:9px;font-weight:600;text-transform:uppercase;color:#a09b8c}
#${SEARCH_ID} .rs-ps-num{font-family:${BUTTON_FONT};font-size:15px;font-weight:700}
#${SEARCH_ID} .rs-ps-note{margin-left:5px;font-size:11px;color:#a09b8c}
#${SEARCH_ID} .rs-ps-part{font-size:11px;color:#a09b8c}
#${SEARCH_ID} .rs-ps-val{color:#cdbe91}
#${SEARCH_ID} .rs-ps-sep{margin:0 4px;font-size:11px;color:#5b5a56}
#${SEARCH_INLINE_ID}{position:fixed;left:0;top:0;display:none;z-index:99999;width:${INLINE_WIDTH}px;height:${INLINE_HEIGHT}px;
  box-sizing:border-box;pointer-events:auto}
#${SEARCH_INLINE_INPUT_ID}{display:block;width:100%;height:100%;margin:0;padding:0 8px 0 28px;box-sizing:border-box;
  font-family:${BODY_FONT};font-size:12px;color:#f0e6d2;background:#010a13;border:1px solid #3c3c41;border-radius:0;
  outline:none;box-shadow:none}
#${SEARCH_INLINE_INPUT_ID}:hover{border-color:#785a28}
#${SEARCH_INLINE_INPUT_ID}:focus{border-color:#c8aa6e;outline:none;box-shadow:none}
#${SEARCH_INLINE_INPUT_ID}::placeholder{color:#5b5a56}
#${SEARCH_INLINE_ID} .rs-ps-icon{position:absolute;left:9px;top:0;height:100%;display:flex;align-items:center;
  color:#a09b8c;pointer-events:none}
#${SEARCH_INLINE_INPUT_ID}:focus + .rs-ps-icon{color:#c8aa6e}
#${SEARCH_CLOSE_ID}{position:absolute;top:13px;right:6px;width:22px;height:22px;margin:0;padding:0;line-height:22px;text-align:center;
  font-family:${BUTTON_FONT};font-size:14px;color:#a09b8c;background:transparent;border:0;cursor:pointer;outline:none}
#${SEARCH_CLOSE_ID}:hover{color:#f0e6d2}
#${SEARCH_INVITE_ID}{flex:none;height:26px;margin:0;padding:0 14px;box-sizing:border-box;white-space:nowrap;
  font-family:${BUTTON_FONT};font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1px;cursor:pointer;
  color:#cdbe91;background:linear-gradient(180deg,#1e2328,#141a1f);border:1px solid #c8aa6e;border-radius:0;outline:none}
#${SEARCH_INVITE_ID}:hover:not(:disabled){color:#f0e6d2;border-color:#f0e6d2;box-shadow:0 0 8px rgba(200,170,110,.35)}
#${SEARCH_INVITE_ID}:disabled{color:#5b5a56;border-color:#3c3c41;cursor:default}
`

// onSearch(text) hears the input (paste, Enter, or a pause in typing),
// onInvite() the Invite button, onClose() the closes the user caused (x,
// Escape) and the one forced by the row hiding; close() itself is silent.
// onOpen() runs when toggle() opens the popup (the caller supplies the view).
// inlineAllowed() says whether the normal lobby's inline box may show (default: always).
export function startPlayerSearch({ doc, reattach, onSearch, onInvite, onClose, onOpen, inlineAllowed }) {
  const style = doc.createElement('style')
  style.id = SEARCH_STYLE_ID
  style.textContent = SEARCH_CSS
  doc.head.appendChild(style)

  const root = doc.createElement('div')
  root.id = SEARCH_ID
  const top = doc.createElement('div')
  top.className = 'rs-ps-top'
  const input = doc.createElement('input')
  input.id = SEARCH_INPUT_ID
  input.type = 'text'
  const result = doc.createElement('div')
  result.className = 'rs-ps-result'
  // The answer and the Invite button share one row under the input.
  const row = doc.createElement('div')
  row.className = 'rs-ps-row'
  top.appendChild(input)
  top.appendChild(row)
  row.appendChild(result)
  const closeButton = doc.createElement('button')
  closeButton.id = SEARCH_CLOSE_ID
  closeButton.textContent = '×'
  const inviteButton = doc.createElement('button')
  inviteButton.id = SEARCH_INVITE_ID
  row.appendChild(inviteButton)
  // The normal lobby's inline box: the entry itself, left of the gear.
  const inline = doc.createElement('div')
  inline.id = SEARCH_INLINE_ID
  const inlineInput = doc.createElement('input')
  inlineInput.id = SEARCH_INLINE_INPUT_ID
  inlineInput.type = 'text'
  const icon = doc.createElement('span')
  icon.className = 'rs-ps-icon'
  icon.innerHTML = MAGNIFIER
  inline.appendChild(inlineInput)
  inline.appendChild(icon)
  doc.body.appendChild(inline)
  root.appendChild(top)
  root.appendChild(closeButton)
  doc.body.appendChild(root)

  const canInline = () => {
    try {
      return !inlineAllowed || inlineAllowed() !== false
    } catch (e) {
      return true
    }
  }
  let view = null
  let spot = null
  let timer = null
  let pasting = false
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
      reattach(inline, doc.body)
      const inlineShown = spot !== null && spot.anchor === 'normal' && canInline()
      write('inlineDisplay', inlineShown ? 'block' : 'none', v => (inline.style.display = v))
      if (inlineShown) {
        const size = Number.isFinite(spot.size) ? spot.size : INLINE_HEIGHT
        write('inlineLeft', spot.left - INLINE_GAP - INLINE_WIDTH, v => (inline.style.left = v + 'px'))
        write('inlineTop', spot.top + (size - INLINE_HEIGHT) / 2, v => (inline.style.top = v + 'px'))
        write('inlinePlaceholder', t('findPlaceholder'), v => (inlineInput.placeholder = v))
      }
      const visible = view !== null && spot !== null && (spot.anchor === 'invite' || inlineShown)
      write('display', visible ? 'block' : 'none', v => (root.style.display = v))
      if (!visible) return
      // Under the Find row it has its own box; under the inline box it hangs from it.
      write('withInput', !inlineShown, v => {
        input.style.display = v ? 'block' : 'none'
        row.style.marginTop = v ? '10px' : '0px'
        // Under the inline box, Escape or a click outside closes it.
        closeButton.style.display = v ? 'block' : 'none'
      })
      write('left', inlineShown ? spot.left - INLINE_GAP : spot.left - GEAR_GAP, v => (root.style.left = v + 'px'))
      write(
        'top',
        inlineShown
          ? spot.top + ((Number.isFinite(spot.size) ? spot.size : INLINE_HEIGHT) - INLINE_HEIGHT) / 2 + INLINE_HEIGHT + PREVIEW_GAP
          : spot.top + ROW_HEIGHT + PREVIEW_GAP,
        v => (root.style.top = v + 'px')
      )
      write('html', view.html, v => (result.innerHTML = v))
      write('placeholder', t('findPlaceholder'), v => (input.placeholder = v))
      write('closeTitle', t('previewDiscard'), v => (closeButton.title = v))
      write('inviteLabel', view.invite.label, v => (inviteButton.textContent = v))
      write('inviteDisabled', view.invite.disabled === true, v => (inviteButton.disabled = v))
      write('inviteShown', view.invite.show === true, v => (inviteButton.style.display = v ? 'block' : 'none'))
    } catch (e) {
      console.warn('[room-shuffle] player search failed', e)
    }
  }

  const cancelTimer = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
    pasting = false
  }
  let from = input
  const search = () => {
    cancelTimer()
    try {
      // The inline box has no popup of its own yet: open it for the answer.
      if (view === null && from === inlineInput && onOpen) onOpen()
      if (view !== null && onSearch) onSearch(from.value)
    } catch (e) {
      console.warn('[room-shuffle] player search failed', e)
    }
  }

  const dismiss = () => {
    if (view === null) return
    cancelTimer()
    view = null
    apply()
    try {
      if (onClose) onClose()
    } catch (e) {
      console.warn('[room-shuffle] player search close failed', e)
    }
  }

  closeButton.addEventListener('click', dismiss)
  inviteButton.addEventListener('click', () => {
    try {
      if (!inviteButton.disabled && view !== null && onInvite) onInvite()
    } catch (e) {
      console.warn('[room-shuffle] invite failed', e)
    }
  })
  // Both boxes feed the same search; the inline one also opens the popup it has none of.
  // An IME composition in progress (or the key that confirms one): not a finished entry.
  const composingEvent = event => Boolean(event) && (event.isComposing === true || event.keyCode === 229)
  const wire = el => {
    let composing = false
    el.addEventListener('paste', () => {
      cancelTimer()
      from = el
      pasting = true
      // The pasted text is in the box only after the event.
      timer = setTimeout(search, 0)
    })
    el.addEventListener('input', event => {
      // The input event of a paste comes right after it: the paste search stands.
      if (pasting || composing || composingEvent(event)) return
      cancelTimer()
      from = el
      timer = setTimeout(search, SEARCH_DEBOUNCE_MS)
    })
    el.addEventListener('compositionstart', () => {
      composing = true
      cancelTimer()
    })
    // The composed text is final now: search after the usual pause.
    el.addEventListener('compositionend', () => {
      composing = false
      cancelTimer()
      from = el
      timer = setTimeout(search, SEARCH_DEBOUNCE_MS)
    })
    el.addEventListener('keydown', event => {
      if (composing || composingEvent(event)) return
      if (event && event.key === 'Enter') {
        from = el
        search()
      }
    })
  }
  wire(input)
  wire(inlineInput)
  inlineInput.addEventListener('focus', () => {
    try {
      if (view === null && String(inlineInput.value).trim() && onOpen) onOpen()
    } catch (e) {
      console.warn('[room-shuffle] player search open failed', e)
    }
  })
  // A click outside the inline box and the popup closes the popup.
  const inside = target => {
    for (let n = target; n; n = n.parentNode || n.parent) if (n === root || n === inline) return true
    return false
  }
  doc.addEventListener('mousedown', event => {
    try {
      if (view !== null && spot !== null && spot.anchor === 'normal' && event && !inside(event.target)) dismiss()
    } catch (e) {
      console.warn('[room-shuffle] player search click failed', e)
    }
  })
  doc.addEventListener('keydown', event => {
    try {
      if (event && event.key === 'Escape') dismiss()
    } catch (e) {
      console.warn('[room-shuffle] player search key failed', e)
    }
  })

  return {
    root,
    input,
    inline,
    inlineInput,
    get open() {
      return view !== null
    },
    // Shows the popup (or replaces what it shows) for this view, focusing the box when it opens.
    show(next) {
      const opening = view === null
      view = next
      apply()
      if (opening && root.style.display === 'block' && spot.anchor === 'invite') {
        try {
          input.focus()
        } catch (e) {
          console.warn('[room-shuffle] player search focus failed', e)
        }
      }
    },
    // Closes without telling onClose (the caller knows).
    close() {
      cancelTimer()
      view = null
      apply()
    },
    // Closes and empties the box (a new lobby).
    reset() {
      cancelTimer()
      view = null
      input.value = ''
      inlineInput.value = ''
      apply()
    },
    toggle() {
      if (view !== null) this.close()
      else if (onOpen) onOpen()
    },
    // Re-reads inlineAllowed (the lobby changed): an inline box that may not show closes its popup.
    refresh() {
      if (view !== null && spot !== null && spot.anchor === 'normal' && !canInline()) dismiss()
      else apply()
    },
    // The gear's spot, as for the action row. A row that is not shown closes the popup.
    place(next) {
      const before = spot
      spot = next && Number.isFinite(next.left) && Number.isFinite(next.top) ? next : null
      const usable = spot !== null && (spot.anchor === 'invite' || (spot.anchor === 'normal' && canInline()))
      // The popup belongs to the spot it opened at: another anchor closes it.
      if (view !== null && (!usable || (before !== null && before.anchor !== spot.anchor))) dismiss()
      else apply()
    }
  }
}
