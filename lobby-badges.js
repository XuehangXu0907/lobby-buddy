// Shows each member's Mayhem rating, KDA and frontline/ranged style as one
// quiet line of text on their banner in the client's normal (matchmade) party
// lobby, with their most played and best win rate champions as small icons
// under it, both above the banner's crest. badgeView is pure; startLobbyBadges
// is the DOM glue and touches nothing at import time. Placement idea only: the
// markup and styling here are our own.

import { reattach } from './index.js'
import { t } from './i18n.js'
import { watchDom } from './dom-watch.js'
import { playerMeta } from './champion-style.js'
import { ratingTone } from './rating.js'
import { cardView, cardSignature, setCard } from './rating-card.js'
import { picksView } from './champion-picks.js'

export const BADGE_CLASS = 'rs-lobby-badge'
export const PICKS_CLASS = 'rs-lobby-picks'
export const BADGE_STYLE_ID = 'lobby-buddy-badges-style'
export const BADGE_POLL_MS = 500

const DISPLAY_FONT = 'var(--font-display, "LoL Display", serif)'
const BODY_FONT = 'var(--font-body, "LoL Body", sans-serif)'
// Quiet on purpose: small text with a soft shadow, no plate or lines (the
// user found the plate too prominent on the banner).
const BADGE_CSS =
  '.rs-lobby-badge{position:absolute;top:0;left:50%;transform:translateX(-50%);z-index:1;display:flex;' +
  'flex-direction:row;align-items:baseline;gap:0;padding:0;white-space:nowrap;background:none;' +
  `font-family:${BODY_FONT};color:#a09b8c;opacity:.9;` +
  'text-shadow:0 1px 2px rgba(0,0,0,.95),0 0 4px rgba(0,0,0,.8);pointer-events:auto}' +
  `.rs-lobby-badge .rs-label{margin-right:3px;font-size:9px;font-weight:600;color:#a09b8c;text-transform:uppercase}` +
  `.rs-lobby-badge .rs-tone-high,.rs-lobby-badge .rs-tone-mid,.rs-lobby-badge .rs-tone-low{` +
  `font-family:${DISPLAY_FONT};font-size:12px;font-weight:700}` +
  '.rs-lobby-badge .rs-tone-high{color:#0ac8b9}' +
  '.rs-lobby-badge .rs-tone-mid{color:#c8aa6e}' +
  '.rs-lobby-badge .rs-tone-low{color:#e84057}' +
  '.rs-lobby-badge .rs-dim{font-size:10px;font-weight:400;color:#a09b8c}' +
  '.rs-lobby-badge .rs-note{margin-left:5px}' +
  '.rs-lobby-badge .rs-part{font-size:10px;font-weight:600;color:#a09b8c}' +
  '.rs-lobby-badge .rs-val{color:#cdbe91}' +
  '.rs-lobby-badge .rs-val.rs-up{color:#0ac8b9}' +
  '.rs-lobby-badge .rs-val.rs-down{color:#e84057}' +
  '.rs-lobby-badge .rs-sep{margin:0 4px;font-size:10px;font-weight:600;color:#5b5a56}'

// The champion icons: two groups (most played on the left, best win rate on
// the right), each a small label over three round icons with a caption under
// each icon. The middle stays empty and lets the pointer through: the client
// puts a member's ... menu button there.
export const PICKS_WIDTH = 156
// Room kept between the icons and the banner's edges; a banner narrower than
// PICKS_WIDTH plus twice this shows the icons scaled down to fit.
export const PICKS_EDGE = 6
const PICKS_CSS =
  `.rs-lobby-picks{position:absolute;top:0;left:50%;transform:translateX(-50%);z-index:1;width:${PICKS_WIDTH}px;` +
  'transform-origin:50% 0;' +
  'display:flex;flex-direction:row;justify-content:space-between;pointer-events:none;' +
  `font-family:${BODY_FONT};text-shadow:0 1px 2px rgba(0,0,0,.95),0 0 4px rgba(0,0,0,.8)}` +
  '.rs-lobby-picks .rs-pick-group{display:flex;flex-direction:column;align-items:center;row-gap:2px}' +
  '.rs-lobby-picks .rs-pick-most{margin-right:auto}' +
  '.rs-lobby-picks .rs-pick-best{margin-left:auto}' +
  '.rs-lobby-picks .rs-pick-label{font-size:9px;font-weight:600;line-height:10px;color:#a09b8c;text-transform:uppercase}' +
  '.rs-lobby-picks .rs-pick-icons{display:flex;flex-direction:row;column-gap:1px}' +
  '.rs-lobby-picks .rs-pick{display:flex;flex-direction:column;align-items:center;width:20px;pointer-events:auto}' +
  '.rs-lobby-picks .rs-pick img{display:block;box-sizing:border-box;width:18px;height:18px;border-radius:50%;' +
  'border:1px solid #785a28;box-shadow:0 0 0 1px rgba(1,10,19,.9)}' +
  '.rs-lobby-picks .rs-pick-cap{margin-top:1px;font-size:9px;font-weight:600;line-height:10px;color:#a09b8c;white-space:nowrap}' +
  '.rs-lobby-picks .rs-pick-cap.rs-tone-high{color:#0ac8b9}' +
  '.rs-lobby-picks .rs-pick-cap.rs-tone-mid{color:#c8aa6e}' +
  '.rs-lobby-picks .rs-pick-cap.rs-tone-low{color:#e84057}'

const BANNER = 'lol-regalia-parties-v2-element'
const IDENTITY = '.player-identity-container'
// Our elements sit beside the banner element, in its parent, not inside it:
// anything inside the banner opens the client's own player popup when hovered.
// They are placed above the banner's crest, relative to the top of the identity
// block (icon and name): the score line, then the champion icons under it.
export const SCORE_OFFSET = -46
export const PICKS_OFFSET = -28
const OWNER_KEY = '__lobbyBuddyBanner'

// The view of one rating info: { text, tone, card, note, label, parts }. tone
// is 'high' | 'mid' | 'low' | null; card is the hover card (see
// rating-card.js), null when there is none; note is a dim extra text ('' when
// none); label is the small word before the number ('' for states without a
// rating); parts is what follows the number: [{ label: 'KDA' | '', value }]
// (KDA, then the play style, then the record with you), only the known ones;
// a part may carry tone 'up' | 'down'. 50 is the team-relative average. bare
// is the row score: just the number, no label or parts. typeOf(championId) is
// the loaded attack type, for the play style. together is the matchmade
// record { games, wins } of this player as your teammate, or null.
export function badgeView(info, { bare = false, typeOf, together = null } = {}) {
  const plain = text => ({ text, tone: null, card: null, note: '', label: '', parts: [] })
  if (!info || info.state === 'loading') return plain('…')
  if (info.state === 'failed') return plain(t('noRating'))
  if (info.state !== 'ready' || !info.rating) return plain('…')
  const rt = info.rating
  if (rt.mark === 'none') return plain(t('noGames'))
  const rating = Math.round(rt.rating)
  const view = {
    text: String(rating),
    tone: ratingTone(rating),
    card: cardView(info, typeOf),
    note: rt.mark === 'few' ? t('fewGames') : '',
    label: '',
    parts: []
  }
  if (bare) return view
  const meta = playerMeta(info, typeOf)
  view.label = t('ratingShort')
  if (meta.kda !== null) view.parts.push({ label: t('kdaLabel'), value: meta.kda })
  if (meta.styleText) view.parts.push({ label: '', value: meta.styleText })
  const record = togetherView(together)
  if (record) {
    view.parts.push({ label: '', value: record.line, tone: record.tone })
    if (view.card) view.card = { ...view.card, together: { label: t('togetherCard'), text: record.card, tone: record.tone } }
  }
  return view
}

// The record with you: { line, card, tone } (tone 'up' with more wins than
// losses, 'down' with fewer, null when even), or null without games together.
export function togetherView(together) {
  const games = together && Number.isFinite(together.games) ? together.games : 0
  if (!(games > 0)) return null
  const w = Math.max(0, Math.min(games, Number.isFinite(together.wins) ? together.wins : 0))
  const l = games - w
  return {
    line: t('togetherLine', { w, l }),
    card: t('togetherValue', { w, l, p: Math.round((w / games) * 100) }),
    tone: w > l ? 'up' : w < l ? 'down' : null
  }
}

const signature = v =>
  [v.text, v.tone || '', cardSignature(v.card), v.note, v.label, ...v.parts.map(p => p.label + '\u0002' + p.value + '\u0002' + (p.tone || ''))].join(
    '\u0001'
  )

function writeBadge(doc, badge, view) {
  badge.setAttribute('data-sig', signature(view))
  setCard(badge, view.card)
  while (badge.firstChild) badge.removeChild(badge.firstChild)
  const add = (className, text) => {
    const el = doc.createElement('span')
    el.className = className
    el.textContent = text
    badge.appendChild(el)
    return el
  }
  if (view.label) add('rs-label', view.label)
  add(view.tone ? 'rs-tone-' + view.tone : 'rs-dim', view.text)
  if (view.note) add('rs-dim rs-note', view.note)
  for (const part of view.parts) {
    add('rs-sep', '·')
    const el = doc.createElement('span')
    el.className = 'rs-part'
    if (part.label) {
      const label = doc.createElement('span')
      label.textContent = part.label + ' '
      el.appendChild(label)
    }
    const value = doc.createElement('span')
    value.className = part.tone ? 'rs-val rs-' + part.tone : 'rs-val'
    value.textContent = part.value
    el.appendChild(value)
    badge.appendChild(el)
  }
}

function removeAll(list) {
  for (const el of Array.from(list)) el.remove()
}

// The icon box for view (a picksView, or null for none): one of existing when
// it already shows view, else a new box (not yet in the page), or null.
function picksBox(doc, existing, view) {
  if (!view) return null
  const sig = JSON.stringify(view)
  const same = existing.find(el => el.getAttribute('data-sig') === sig)
  if (same) return same
  const make = (tag, className, parent) => {
    const el = doc.createElement(tag)
    if (className) el.className = className
    parent.appendChild(el)
    return el
  }
  const box = doc.createElement('div')
  box.className = PICKS_CLASS
  box.setAttribute('data-sig', sig)
  for (const row of view.rows) {
    const group = make('div', 'rs-pick-group rs-pick-' + row.key, box)
    make('span', 'rs-pick-label', group).textContent = row.label
    const icons = make('div', 'rs-pick-icons', group)
    for (const icon of row.icons) {
      const pick = make('div', 'rs-pick', icons)
      setCard(pick, icon.card)
      const img = make('img', '', pick)
      img.setAttribute('src', icon.src)
      img.setAttribute('alt', '')
      img.setAttribute('draggable', 'false')
      make('span', icon.tone ? 'rs-pick-cap rs-tone-' + icon.tone : 'rs-pick-cap', pick).textContent = icon.caption
    }
  }
  return box
}

// The transform of the icon box on a banner width px wide: centred, and scaled
// down when the banner leaves less than PICKS_EDGE px on each side.
export function picksTransform(width) {
  const room = width - 2 * PICKS_EDGE
  if (!(room > 0) || room >= PICKS_WIDTH) return 'translateX(-50%)'
  return `translateX(-50%) scale(${(room / PICKS_WIDTH).toFixed(3)})`
}

// Puts el offset px from the top of the identity block, centred on it, in
// host's coordinates; with fit (the banner element), sized to the banner's
// width. Leaves it as it was while the boxes are not laid out.
function placeAt(identity, host, el, offset, fit) {
  if (typeof identity.getBoundingClientRect !== 'function' || typeof host.getBoundingClientRect !== 'function') return
  const id = identity.getBoundingClientRect()
  const box = host.getBoundingClientRect()
  if (!(id.width > 0) || !(box.width > 0)) return
  const left = Math.round(id.left - box.left + id.width / 2) + 'px'
  const top = Math.round(id.top - box.top + offset) + 'px'
  if (el.style.left !== left) el.style.left = left
  if (el.style.top !== top) el.style.top = top
  if (fit && typeof fit.getBoundingClientRect === 'function') {
    const width = fit.getBoundingClientRect().width
    const transform = width > 0 ? picksTransform(width) : ''
    if (transform && el.style.transform !== transform) el.style.transform = transform
  }
}

// Whether the identity block of the banner in host is really on screen: laid
// out, and on top at its centre. A profile opened from the lobby paints over
// the lobby, which stays laid out underneath, while our elements (z-index 1)
// would still paint over the profile. Our own elements (the plugin's ids
// start with OWN_ID_PREFIX) do not count as covering. Judged only where the
// page can tell (getBoundingClientRect and elementFromPoint).
const OWN_ID_PREFIX = 'lobby-buddy'
function bannerShown(doc, identity, host) {
  if (typeof doc.elementFromPoint !== 'function' || typeof identity.getBoundingClientRect !== 'function') return true
  const r = identity.getBoundingClientRect()
  if (!(r.width > 0) || !(r.height > 0)) return false
  const hit = doc.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2))
  for (let n = hit; n; n = n.parentNode || n.host) {
    if (n === host) return true
    if (typeof n.id === 'string' && n.id.startsWith(OWN_ID_PREFIX)) return true
  }
  return false
}

// getMembers() returns [{ puuid, summonerId }] or null (not a normal Mayhem
// lobby); getInfo(puuid) returns the ratings service entry; getType(championId)
// the loaded attack type ('melee' | 'ranged' | undefined), optional;
// getName(championId) the champion's name for the icons' cards, optional;
// getTogether(puuid) the matchmade record { games, wins } of that player as
// your teammate, or null, optional.
export function startLobbyBadges({ doc, win, getMembers, getInfo, getType, getName, getTogether }) {
  let style = null
  const sweep = () => {
    removeAll(doc.querySelectorAll('.' + BADGE_CLASS))
    removeAll(doc.querySelectorAll('.' + PICKS_CLASS))
  }
  const tick = () => {
    try {
      const head = doc.head || doc.body
      if (!style) {
        style = doc.createElement('style')
        style.id = BADGE_STYLE_ID
        style.textContent = BADGE_CSS + PICKS_CSS
        head.appendChild(style)
      } else {
        reattach(style, head)
      }
      const members = getMembers()
      if (!members) {
        sweep()
        return
      }
      // Everything shown this tick; any other badge or icon box is removed below.
      const kept = new Set()
      for (const banner of Array.from(doc.querySelectorAll(BANNER))) {
        const container = banner.querySelector(IDENTITY)
        const host = banner.parentNode
        const puuid = banner.getAttribute('puuid')
        const sid = banner.getAttribute('summoner-id')
        const member =
          (puuid && members.find(m => m.puuid === puuid)) ||
          (sid && members.find(m => m.summonerId !== undefined && m.summonerId !== null && String(m.summonerId) === String(sid))) ||
          null
        if (!container || !host || host === doc || !member) continue
        if (!bannerShown(doc, container, host)) continue
        if (!host.style.position) {
          const position = typeof win.getComputedStyle === 'function' ? win.getComputedStyle(host).position : 'static'
          if (position === 'static') host.style.position = 'relative'
        }
        const own = cls =>
          Array.from(host.querySelectorAll('.' + cls)).filter(el => el.parentNode === host && el[OWNER_KEY] === banner)
        const info = getInfo(member.puuid)
        const view = badgeView(info, { typeOf: getType, together: getTogether ? getTogether(member.puuid) : null })
        let badge = own(BADGE_CLASS).find(el => el.getAttribute('data-sig') === signature(view))
        if (!badge) {
          badge = doc.createElement('div')
          badge.className = BADGE_CLASS
          badge[OWNER_KEY] = banner
          writeBadge(doc, badge, view)
          host.appendChild(badge)
        }
        kept.add(badge)
        placeAt(container, host, badge, SCORE_OFFSET)
        const box = picksBox(doc, own(PICKS_CLASS), picksView(info, getName || (() => undefined)))
        if (box) {
          if (box.parentNode !== host) {
            box[OWNER_KEY] = banner
            host.appendChild(box)
          }
          kept.add(box)
          placeAt(container, host, box, PICKS_OFFSET, banner)
        }
      }
      // Badges and icons of banners that are gone, changed or no longer map to a member.
      for (const el of [...doc.querySelectorAll('.' + BADGE_CLASS), ...doc.querySelectorAll('.' + PICKS_CLASS)]) {
        if (!kept.has(el)) el.remove()
      }
    } catch (e) {
      console.warn('[lobby-buddy] lobby badges failed', e)
    }
  }
  const timer = win.setInterval(tick, BADGE_POLL_MS)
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
