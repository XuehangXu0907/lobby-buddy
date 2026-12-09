// Shows each member's Mayhem rating as a small pill under their banner in the
// client's normal (matchmade) party lobby. badgeView is pure; startLobbyBadges
// is the DOM glue and touches nothing at import time. Placement idea only: the
// markup and styling here are our own.

import { reattach, ratingTitle } from './index.js'
import { t } from './i18n.js'

export const BADGE_CLASS = 'rs-lobby-badge'
export const BADGE_STYLE_ID = 'room-shuffle-badges-style'
export const BADGE_POLL_MS = 500

const BADGE_CSS =
  '.rs-lobby-badge{position:absolute;top:12px;left:50%;transform:translateX(-50%);display:flex;' +
  'flex-direction:row;gap:4px;padding:3px 7px;background:rgba(1,10,19,.72);' +
  'border:1px solid rgba(200,170,110,.28);border-radius:3px;font-size:10.5px;font-weight:700;' +
  'white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.5);color:#a09b8c;pointer-events:auto}' +
  '.rs-lobby-badge .rs-tone-high{color:#0ac8b9}' +
  '.rs-lobby-badge .rs-tone-mid{color:#c8aa6e}' +
  '.rs-lobby-badge .rs-tone-low{color:#e84057}' +
  '.rs-lobby-badge .rs-dim{color:#a09b8c;font-weight:400}'

const BANNER = 'lol-regalia-parties-v2-element'
const IDENTITY = '.player-identity-container'

// The view of one rating info: { text, tone, title, note }. tone is
// 'high' | 'mid' | 'low' | null; note is a dim extra text ('' when none).
// 50 is the team-relative average. bare shows just the number of a ready rating.
export function badgeView(info, { bare = false } = {}) {
  const plain = text => ({ text, tone: null, title: '', note: '' })
  if (!info || info.state === 'loading') return plain('…')
  if (info.state === 'failed') return plain(t('noRating'))
  if (info.state !== 'ready' || !info.rating) return plain('…')
  const rt = info.rating
  if (rt.mark === 'none') return plain(t('noGames'))
  const rating = Math.round(rt.rating)
  return {
    text: bare ? String(rating) : t('ratingLabel', { n: rating }),
    tone: rating >= 60 ? 'high' : rating >= 45 ? 'mid' : 'low',
    title: ratingTitle(rt),
    note: rt.mark === 'few' ? t('fewGames') : ''
  }
}

const signature = v => [v.text, v.tone || '', v.title, v.note].join('\u0001')

function writeBadge(doc, badge, view) {
  badge.setAttribute('data-sig', signature(view))
  badge.setAttribute('title', view.title)
  while (badge.firstChild) badge.removeChild(badge.firstChild)
  const main = doc.createElement('span')
  main.className = view.tone ? 'rs-tone-' + view.tone : 'rs-dim'
  main.textContent = view.text
  badge.appendChild(main)
  if (view.note) {
    const note = doc.createElement('span')
    note.className = 'rs-dim'
    note.textContent = view.note
    badge.appendChild(note)
  }
}

function removeAll(list) {
  for (const el of Array.from(list)) el.remove()
}

// getMembers() returns [{ puuid, summonerId }] or null (not a normal Mayhem
// lobby); getInfo(puuid) returns the ratings service entry.
export function startLobbyBadges({ doc, win, getMembers, getInfo }) {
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
        const view = badgeView(getInfo(member.puuid))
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
