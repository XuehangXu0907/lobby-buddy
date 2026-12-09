// Shows each member's Mayhem rating, KDA and frontline/ranged style as one
// line on a dark plate under their banner in the client's normal (matchmade)
// party lobby. badgeView is pure; startLobbyBadges
// is the DOM glue and touches nothing at import time. Placement idea only: the
// markup and styling here are our own.

import { reattach, ratingTitle } from './index.js'
import { t } from './i18n.js'
import { playerMeta, metaTitleLines } from './champion-style.js'

export const BADGE_CLASS = 'rs-lobby-badge'
export const BADGE_STYLE_ID = 'room-shuffle-badges-style'
export const BADGE_POLL_MS = 500

const DISPLAY_FONT = 'var(--font-display, "LoL Display", serif)'
const BODY_FONT = 'var(--font-body, "LoL Body", sans-serif)'
const HAIRLINE =
  'content:"";position:absolute;left:0;right:0;height:1px;' +
  'background:linear-gradient(90deg,transparent,rgba(200,170,110,.9),transparent)'

const BADGE_CSS =
  '.rs-lobby-badge{position:absolute;top:10px;left:50%;transform:translateX(-50%);display:flex;' +
  'flex-direction:row;align-items:baseline;gap:0;padding:3px 16px 4px;white-space:nowrap;' +
  'background:radial-gradient(ellipse at center,rgba(1,10,19,.92) 40%,rgba(1,10,19,.6) 75%,rgba(1,10,19,0) 100%);' +
  `font-family:${BODY_FONT};color:#a09b8c;pointer-events:auto}` +
  `.rs-lobby-badge::before{${HAIRLINE};top:0}` +
  `.rs-lobby-badge::after{${HAIRLINE};bottom:0}` +
  `.rs-lobby-badge .rs-label{margin-right:4px;font-size:9.5px;font-weight:600;color:#a09b8c;text-transform:uppercase}` +
  `.rs-lobby-badge .rs-tone-high,.rs-lobby-badge .rs-tone-mid,.rs-lobby-badge .rs-tone-low{` +
  `font-family:${DISPLAY_FONT};font-size:16px;font-weight:700}` +
  '.rs-lobby-badge .rs-tone-high{color:#0ac8b9}' +
  '.rs-lobby-badge .rs-tone-mid{color:#c8aa6e}' +
  '.rs-lobby-badge .rs-tone-low{color:#e84057}' +
  '.rs-lobby-badge .rs-dim{font-size:11px;font-weight:400;color:#a09b8c}' +
  '.rs-lobby-badge .rs-note{margin-left:6px}' +
  '.rs-lobby-badge .rs-part{font-size:11px;font-weight:600;color:#a09b8c}' +
  '.rs-lobby-badge .rs-val{color:#f0e6d2}' +
  '.rs-lobby-badge .rs-sep{margin:0 6px;font-size:11px;font-weight:600;color:#785a28}'

const BANNER = 'lol-regalia-parties-v2-element'
const IDENTITY = '.player-identity-container'

// The view of one rating info: { text, tone, title, note, label, parts }. tone
// is 'high' | 'mid' | 'low' | null; note is a dim extra text ('' when none);
// label is the small word before the number ('' for states without a rating);
// parts is what follows the number: [{ label: 'KDA' | '', value }] (KDA, then
// the play style), only the known ones. 50 is the team-relative average.
// bare is the row score: just the number, no label, parts or extra tooltip.
// typeOf(championId) is the loaded attack type, for the play style.
export function badgeView(info, { bare = false, typeOf } = {}) {
  const plain = text => ({ text, tone: null, title: '', note: '', label: '', parts: [] })
  if (!info || info.state === 'loading') return plain('…')
  if (info.state === 'failed') return plain(t('noRating'))
  if (info.state !== 'ready' || !info.rating) return plain('…')
  const rt = info.rating
  if (rt.mark === 'none') return plain(t('noGames'))
  const rating = Math.round(rt.rating)
  const view = {
    text: String(rating),
    tone: rating >= 60 ? 'high' : rating >= 45 ? 'mid' : 'low',
    title: ratingTitle(rt),
    note: rt.mark === 'few' ? t('fewGames') : '',
    label: '',
    parts: []
  }
  if (bare) return view
  const meta = playerMeta(info, typeOf)
  view.label = t('ratingShort')
  if (meta.kda !== null) view.parts.push({ label: t('kdaLabel'), value: meta.kda })
  if (meta.styleText) view.parts.push({ label: '', value: meta.styleText })
  view.title = [view.title, ...metaTitleLines(info, typeOf)].filter(Boolean).join('\n')
  return view
}

const signature = v =>
  [v.text, v.tone || '', v.title, v.note, v.label, ...v.parts.map(p => p.label + '\u0002' + p.value)].join('\u0001')

function writeBadge(doc, badge, view) {
  badge.setAttribute('data-sig', signature(view))
  badge.setAttribute('title', view.title)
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
    value.className = 'rs-val'
    value.textContent = part.value
    el.appendChild(value)
    badge.appendChild(el)
  }
}

function removeAll(list) {
  for (const el of Array.from(list)) el.remove()
}

// getMembers() returns [{ puuid, summonerId }] or null (not a normal Mayhem
// lobby); getInfo(puuid) returns the ratings service entry; getType(championId)
// the loaded attack type ('melee' | 'ranged' | undefined), optional.
export function startLobbyBadges({ doc, win, getMembers, getInfo, getType }) {
  let style = null
  const sweep = () => removeAll(doc.querySelectorAll('.' + BADGE_CLASS))
  const tick = () => {
    try {
      const head = doc.head || doc.body
      if (!style) {
        style = doc.createElement('style')
        style.id = BADGE_STYLE_ID
        style.textContent = BADGE_CSS
        head.appendChild(style)
      } else {
        reattach(style, head)
      }
      const members = getMembers()
      if (!members) {
        sweep()
        return
      }
      for (const banner of Array.from(doc.querySelectorAll(BANNER))) {
        const container = banner.querySelector(IDENTITY)
        const puuid = banner.getAttribute('puuid')
        const sid = banner.getAttribute('summoner-id')
        const member =
          (puuid && members.find(m => m.puuid === puuid)) ||
          (sid && members.find(m => m.summonerId !== undefined && m.summonerId !== null && String(m.summonerId) === String(sid))) ||
          null
        const badges = container ? Array.from(container.querySelectorAll('.' + BADGE_CLASS)) : []
        if (!container || !member) {
          removeAll(badges)
          continue
        }
        if (!container.style.position) container.style.position = 'relative'
        const view = badgeView(getInfo(member.puuid), { typeOf: getType })
        if (badges.length === 1 && badges[0].getAttribute('data-sig') === signature(view)) continue
        removeAll(badges)
        const badge = doc.createElement('div')
        badge.className = BADGE_CLASS
        writeBadge(doc, badge, view)
        container.appendChild(badge)
      }
      // Badges whose banner is gone or no longer maps to a member.
      for (const badge of Array.from(doc.querySelectorAll('.' + BADGE_CLASS))) {
        const banner = badge.closest ? badge.closest(BANNER) : null
        if (!banner) badge.remove()
      }
    } catch (e) {
      console.warn('[room-shuffle] lobby badges failed', e)
    }
  }
  const timer = win.setInterval(tick, BADGE_POLL_MS)
  tick()
  return { tick, stop: () => win.clearInterval(timer) }
}
