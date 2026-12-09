// Shows the same score line and champion icons as the party lobby banners on
// the own team's rows in champion select (ARAM Mayhem): the score above the
// champion name, the icons under the summoner name, both left-aligned with
// that text. readChampSelectTeam is pure; startChampSelectBadges is the DOM
// glue and touches nothing at import time. Placement idea only: the markup and
// styling here are our own.

import { reattach } from './index.js'
import { watchDom } from './dom-watch.js'
import { badgeView, badgeSignature, writeBadge, picksBox, badgeCss, picksCss } from './lobby-badges.js'
import { picksView } from './champion-picks.js'
import { foldName } from './text-clean.js'

export const CS_BADGE_CLASS = 'rs-cs-badge'
export const CS_PICKS_CLASS = 'rs-cs-picks'
export const CS_STYLE_ID = 'lobby-buddy-cs-badges-style'
export const CS_POLL_MS = 500

// The row's text block (champion name over summoner name) measured in the
// client: 156 px wide, 24 px below the row's top, 78 px row height. The score
// goes in the free strip above it, the icons in the one below it.
export const CS_SCORE_OFFSET = -17
export const CS_PICKS_GAP = 2
// As wide as the text block above it.
export const CS_PICKS_WIDTH = 156
// Champ select shows only the most played champions (the user dropped the
// best win rate group here: "选人界面的胜率英雄不用显示了").
export const CS_PICK_ROWS = ['most']

// Same look as the lobby, laid out for a row: left-aligned instead of centred,
// the label beside the icons and no caption under them (games are in the
// icon's card), so everything stays inside the row: with a caption the icons
// ran into the next row's score ("太紧了"). Built when
// first needed: lobby-badges.js may still be loading when this module is (the
// modules import each other through index.js).
const csCss = () =>
  badgeCss(CS_BADGE_CLASS) +
  picksCss(CS_PICKS_CLASS) +
  `.${CS_BADGE_CLASS}{left:0;transform:none}` +
  `.${CS_PICKS_CLASS}{left:0;transform:none;transform-origin:0 0;width:${CS_PICKS_WIDTH}px}` +
  `.${CS_PICKS_CLASS} .rs-pick-group{flex-direction:row;align-items:flex-start;column-gap:3px}` +
  `.${CS_PICKS_CLASS} .rs-pick-label{line-height:18px}` +
  `.${CS_PICKS_CLASS} .rs-pick-cap{display:none}`

const COLUMN = '.summoner-array.your-party'
const ROW = '.summoner-object'
const DETAILS = '.player-details'
const NAME = '.player-name-wrapper'
const OWNER_KEY = '__lobbyBuddyRow'

// The players of the own team in a champ select session whose names the client
// shows: [{ puuid, name, self }] (self: the local player), or null without a
// session. Bots and hidden names (no puuid) are left out.
export function readChampSelectTeam(session) {
  if (!session || !Array.isArray(session.myTeam)) return null
  return session.myTeam
    .filter(p => p && typeof p.puuid === 'string' && p.puuid && p.nameVisibilityType !== 'HIDDEN')
    .map(p => ({
      puuid: p.puuid,
      name: typeof p.gameName === 'string' ? p.gameName.trim() : '',
      self: p.cellId === session.localPlayerCellId
    }))
}

// The team member shown in row: the local player for the client's own row,
// else the one whose name the row shows (only when exactly one has it; the
// client may wrap names in invisible marks, so names are folded first).
function memberOf(row, team) {
  if (row.classList && row.classList.contains('is-self')) return team.find(m => m.self) || null
  const label = row.querySelector(NAME)
  const name = label ? foldName(label.textContent) : ''
  if (!name) return null
  const named = team.filter(m => !m.self && foldName(m.name) === name)
  return named.length === 1 ? named[0] : null
}

// Puts el at the left edge of the text block, top px from its top (or from
// its bottom with below), in the row's coordinates. Leaves it as it was while
// the boxes are not laid out.
function placeBy(details, row, el, top, below) {
  if (typeof details.getBoundingClientRect !== 'function' || typeof row.getBoundingClientRect !== 'function') return
  const d = details.getBoundingClientRect()
  const r = row.getBoundingClientRect()
  if (!(d.width > 0) || !(r.width > 0)) return
  const left = Math.round(d.left - r.left) + 'px'
  const y = Math.round((below ? d.bottom : d.top) - r.top + top) + 'px'
  if (el.style.left !== left) el.style.left = left
  if (el.style.top !== y) el.style.top = y
}

// The icons for a row: picksView's groups that champ select shows, or null.
export function csPicksView(view) {
  const rows = view ? view.rows.filter(row => CS_PICK_ROWS.includes(row.key)) : []
  return rows.length ? { ...view, rows } : null
}

// getTeam() returns readChampSelectTeam's list, or null (not a Mayhem champ
// select, or Show ratings off); getInfo(puuid) the ratings service entry;
// getType(championId) the loaded attack type, optional; getName(championId)
// the champion's name for the icons' cards, optional.
export function startChampSelectBadges({ doc, win, getTeam, getInfo, getType, getName }) {
  let style = null
  const tick = () => {
    try {
      const team = getTeam()
      const kept = new Set()
      const column = team && team.length ? doc.querySelector(COLUMN) : null
      if (column) {
        const head = doc.head || doc.body
        if (!style) {
          style = doc.createElement('style')
          style.id = CS_STYLE_ID
          style.textContent = csCss()
          head.appendChild(style)
        } else {
          reattach(style, head)
        }
        for (const row of Array.from(column.querySelectorAll(ROW))) {
          const details = row.querySelector(DETAILS)
          const member = details ? memberOf(row, team) : null
          if (!member) continue
          if (!row.style.position) {
            const position = typeof win.getComputedStyle === 'function' ? win.getComputedStyle(row).position : 'static'
            if (position === 'static') row.style.position = 'relative'
          }
          const own = cls => Array.from(row.querySelectorAll('.' + cls)).filter(el => el.parentNode === row && el[OWNER_KEY] === row)
          const info = getInfo(member.puuid)
          const view = badgeView(info, { typeOf: getType })
          let badge = own(CS_BADGE_CLASS).find(el => el.getAttribute('data-sig') === badgeSignature(view))
          if (!badge) {
            badge = doc.createElement('div')
            badge.className = CS_BADGE_CLASS
            badge[OWNER_KEY] = row
            writeBadge(doc, badge, view)
            row.appendChild(badge)
          }
          kept.add(badge)
          placeBy(details, row, badge, CS_SCORE_OFFSET, false)
          const box = picksBox(doc, own(CS_PICKS_CLASS), csPicksView(picksView(info, getName || (() => undefined))), CS_PICKS_CLASS)
          if (box) {
            if (box.parentNode !== row) {
              box[OWNER_KEY] = row
              row.appendChild(box)
            }
            kept.add(box)
            placeBy(details, row, box, CS_PICKS_GAP, true)
          }
        }
      }
      // Rows that are gone, changed or no longer map to a player, and anything
      // left when champ select ends.
      for (const el of [...doc.querySelectorAll('.' + CS_BADGE_CLASS), ...doc.querySelectorAll('.' + CS_PICKS_CLASS)]) {
        if (!kept.has(el)) el.remove()
      }
    } catch (e) {
      console.warn('[lobby-buddy] champ select badges failed', e)
    }
  }
  const timer = win.setInterval(tick, CS_POLL_MS)
  // Follow the client's re-renders at once; the poll stays as a fallback.
  const unwatch = watchDom(win, doc, tick)
  tick()
  return {
    tick,
    stop: () => {
      win.clearInterval(timer)
      unwatch()
    }
  }
}
