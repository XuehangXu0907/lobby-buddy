// The rating hover card: a small panel in the client's own colors that shows a
// player's item scores as bars around the 50 average, their average KDA and
// their frontline / ranged split. It replaces the browser's plain title
// tooltip on the lobby badges and the custom lobby scores.
//
// cardView and placeCard are pure. setCard marks an element as carrying a
// card; startRatingCard is the DOM glue: one card element for the whole
// client, shown while the pointer is over a marked element.

import { t } from './i18n.js'
import { playerMeta } from './champion-style.js'
import { ratingTone } from './rating.js'

export const CARD_ID = 'lobby-buddy-rating-card'
export const CARD_STYLE_ID = 'lobby-buddy-rating-card-style'
export const CARD_POLL_MS = 500
const CARD_KEY = '__lobbyBuddyCard'
const CARD_WIDTH = 264
const CHAMPION_CARD_WIDTH = 176
const MARGIN = 8
const GAP = 6

export const ITEM_KEYS = [
  ['damage', 'itemDamage'],
  ['kp', 'itemKp'],
  ['taken', 'itemTaken'],
  ['cc', 'itemCc'],
  ['protect', 'itemProtect'],
  ['win', 'itemWin'],
  ['structures', 'itemStructures'],
  ['minions', 'itemMinions']
]

// Bands of an item score or a win rate: 60 and up is good, under 45 is poor.
// The rating number has its own bands (ratingTone in rating.js).
export const toneOf = value => (value >= 60 ? 'high' : value >= 45 ? 'mid' : 'low')

// Everything the card shows, with its words in the current language, or null
// when there is nothing beyond the number (no rating, no games):
// { label, rating, tone, sub, items: [{ key, label, value, tone }],
//   kda: { label, text } | null, style: { front, frontText, rangedText } | null }.
// typeOf(championId) is the loaded attack type, for the play style.
export function cardView(info, typeOf) {
  const rt = info && info.state === 'ready' ? info.rating : null
  if (!rt || rt.mark === 'none' || !Number.isFinite(rt.rating)) return null
  const scores = rt.items || {}
  const items = ITEM_KEYS.filter(([key]) => Number.isFinite(scores[key])).map(([key, labelKey]) => {
    const value = Math.round(scores[key])
    return { key, label: t(labelKey), value, tone: toneOf(value) }
  })
  let kda = null
  if (rt.kda && rt.kda.games > 0) {
    const avg = n => (n / rt.kda.games).toFixed(1)
    kda = { label: t('cardKda'), text: `${avg(rt.kda.kills)} / ${avg(rt.kda.deaths)} / ${avg(rt.kda.assists)}` }
  }
  const meta = playerMeta(info, typeOf)
  let style = null
  if (meta.style) {
    const front = Math.round(meta.meleeShare * 100)
    style = { front, frontText: t('cardFront', { n: front }), rangedText: t('cardRanged', { n: 100 - front }) }
  }
  if (!items.length && !kda && !style) return null
  const rating = Math.round(rt.rating)
  const sub = [
    Number.isFinite(rt.count) ? t('cardGames', { n: rt.count }) : '',
    rt.mark === 'few' ? t('fewGames') : '',
    items.length ? t('cardAverage') : ''
  ]
  return {
    label: t('ratingShort'),
    rating,
    tone: ratingTone(rating),
    sub: sub.filter(Boolean).join(' · '),
    items,
    kda,
    style
  }
}

// Where the card goes: centered under the hovered element, above it when it
// does not fit below, and always inside the window.
// host is a rect { left, top, right, bottom }; size { width, height };
// viewport { width, height }. Returns { left, top } in pixels.
export function placeCard(host, size, viewport) {
  const center = (host.left + host.right) / 2
  const maxLeft = Math.max(MARGIN, viewport.width - size.width - MARGIN)
  const left = Math.min(Math.max(center - size.width / 2, MARGIN), maxLeft)
  let top = host.bottom + GAP
  if (top + size.height > viewport.height - MARGIN && host.top - GAP - size.height >= MARGIN) {
    top = host.top - GAP - size.height
  }
  return { left: Math.round(left), top: Math.round(Math.max(MARGIN, top)) }
}

// Gives el a card (a cardView or a champion card) to show on hover; null removes it.
export function setCard(el, view) {
  el[CARD_KEY] = view || null
}

export const cardOf = el => (el && el[CARD_KEY]) || null

// A stable text of a card view, for the writers' change signatures.
export const cardSignature = view => (view ? JSON.stringify(view) : '')

const DISPLAY_FONT = 'var(--font-display, "LoL Display", serif)'
const BODY_FONT = 'var(--font-body, "LoL Body", sans-serif)'
const TONE_COLORS = { high: '#0ac8b9', mid: '#c8aa6e', low: '#e84057' }
const FRONT_COLOR = '#c8aa6e'
const RANGED_COLOR = '#0397ab'
const TOGETHER_COLORS = { up: '#0ac8b9', down: '#e84057' }

const CARD_CSS =
  `#${CARD_ID}{position:fixed;z-index:10050;display:none;box-sizing:border-box;width:${CARD_WIDTH}px;` +
  'padding:10px 12px 11px;background:#010a13;border:1px solid #785a28;' +
  'box-shadow:0 0 0 1px rgba(1,10,19,.85),0 6px 18px rgba(0,0,0,.6);' +
  `font-family:${BODY_FONT};font-size:12px;line-height:1.35;color:#a09b8c;pointer-events:none;text-align:left}` +
  `#${CARD_ID} .lbc-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;` +
  'column-gap:8px;padding-bottom:7px;margin-bottom:8px;border-bottom:1px solid #1e2328}' +
  `#${CARD_ID} .lbc-label{margin-right:5px;font-size:10px;font-weight:700;letter-spacing:.08em;` +
  'text-transform:uppercase;color:#a09b8c}' +
  `#${CARD_ID} .lbc-rating{font-family:${DISPLAY_FONT};font-size:20px;font-weight:700;line-height:1}` +
  `#${CARD_ID} .lbc-sub{font-size:10px;color:#5b5a56}` +
  `#${CARD_ID} .lbc-grid{display:grid;align-items:center;column-gap:6px;row-gap:6px;` +
  'grid-template-columns:max-content minmax(16px,1fr) 18px max-content minmax(16px,1fr) 18px}' +
  `#${CARD_ID} .lbc-name{white-space:nowrap}` +
  `#${CARD_ID} .lbc-right{margin-left:8px}` +
  `#${CARD_ID} .lbc-bar{position:relative;height:4px;background:#1e2328}` +
  `#${CARD_ID} .lbc-fill{position:absolute;left:0;top:0;bottom:0}` +
  `#${CARD_ID} .lbc-avg{position:absolute;left:50%;top:-2px;bottom:-2px;width:1px;background:#5b5a56}` +
  `#${CARD_ID} .lbc-val{text-align:right;font-weight:700}` +
  `#${CARD_ID} .lbc-foot{display:flex;flex-direction:column;row-gap:5px;margin-top:9px;padding-top:8px;` +
  'border-top:1px solid #1e2328}' +
  `#${CARD_ID} .lbc-kv{display:flex;justify-content:space-between;column-gap:8px}` +
  `#${CARD_ID} .lbc-strong{color:#f0e6d2}` +
  `#${CARD_ID} .lbc-split{display:flex;height:4px;background:#1e2328}` +
  `#${CARD_ID} .lbc-title{font-family:${DISPLAY_FONT};font-size:14px;font-weight:700;color:#f0e6d2}` +
  `#${CARD_ID} .lbc-rows{display:flex;flex-direction:column;row-gap:5px}`

// The card's width for a view: a champion card (see champion-picks.js) is narrower.
export const cardWidth = view => (view && view.kind === 'champion' ? CHAMPION_CARD_WIDTH : CARD_WIDTH)

// Fills card (an element) with view, replacing what it held.
export function renderCard(doc, card, view) {
  while (card.firstChild) card.removeChild(card.firstChild)
  card.style.width = cardWidth(view) + 'px'
  const el = (parent, className, text) => {
    const node = doc.createElement('div')
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    parent.appendChild(node)
    return node
  }
  const span = (parent, className, text, color) => {
    const node = doc.createElement('span')
    if (className) node.className = className
    node.textContent = text
    if (color) node.style.color = color
    parent.appendChild(node)
    return node
  }
  if (view.kind === 'champion') {
    const head = el(card, 'lbc-head')
    span(head, 'lbc-title', view.title)
    if (view.sub) span(head, 'lbc-sub', view.sub)
    const rows = el(card, 'lbc-rows')
    for (const row of view.rows) {
      const line = el(rows, 'lbc-kv')
      span(line, '', row.label)
      span(line, 'lbc-strong', row.value, row.tone ? TONE_COLORS[row.tone] : undefined)
    }
    return
  }
  const head = el(card, 'lbc-head')
  const main = el(head, '')
  span(main, 'lbc-label', view.label)
  span(main, 'lbc-rating', String(view.rating), TONE_COLORS[view.tone])
  if (view.sub) span(head, 'lbc-sub', view.sub)
  if (view.items.length) {
    const grid = el(card, 'lbc-grid')
    view.items.forEach((item, i) => {
      span(grid, i % 2 ? 'lbc-name lbc-right' : 'lbc-name', item.label)
      const bar = el(grid, 'lbc-bar')
      const fill = el(bar, 'lbc-fill')
      fill.style.width = `${Math.min(100, Math.max(0, item.value))}%`
      fill.style.background = TONE_COLORS[item.tone]
      el(bar, 'lbc-avg')
      span(grid, 'lbc-val', String(item.value), TONE_COLORS[item.tone])
    })
  }
  if (view.kda || view.style || view.together) {
    const foot = el(card, 'lbc-foot')
    if (view.kda) {
      const row = el(foot, 'lbc-kv')
      span(row, '', view.kda.label)
      span(row, 'lbc-strong', view.kda.text)
    }
    if (view.style) {
      const row = el(foot, 'lbc-kv')
      span(row, '', view.style.frontText, FRONT_COLOR)
      span(row, '', view.style.rangedText, RANGED_COLOR)
      const split = el(foot, 'lbc-split')
      const front = el(split, '')
      front.style.width = `${view.style.front}%`
      front.style.background = FRONT_COLOR
      const ranged = el(split, '')
      ranged.style.width = `${100 - view.style.front}%`
      ranged.style.background = RANGED_COLOR
    }
    if (view.together) {
      const row = el(foot, 'lbc-kv')
      span(row, '', view.together.label)
      span(row, 'lbc-strong', view.together.text, TOGETHER_COLORS[view.together.tone])
    }
  }
}

// The element under target (or target itself) that carries a card, or null.
function hostOf(doc, target) {
  for (let node = target; node && node !== doc; node = node.parentNode) {
    if (cardOf(node)) return node
  }
  return null
}

// Shows the card of whatever marked element the pointer is over. Returns
// { hide, stop }. Nothing is added to the page until a card is first shown.
export function startRatingCard({ doc, win }) {
  let card = null
  let style = null
  let host = null
  const ensure = () => {
    const head = doc.head || doc.body
    if (!style || !style.isConnected) {
      style = doc.getElementById(CARD_STYLE_ID) || doc.createElement('style')
      style.id = CARD_STYLE_ID
      style.textContent = CARD_CSS
      head.appendChild(style)
    }
    if (!card || !card.isConnected) {
      card = doc.getElementById(CARD_ID) || doc.createElement('div')
      card.id = CARD_ID
      doc.body.appendChild(card)
    }
  }
  const hide = () => {
    host = null
    if (card) card.style.display = 'none'
  }
  const show = el => {
    const view = cardOf(el)
    if (!view) return hide()
    ensure()
    renderCard(doc, card, view)
    card.style.display = 'block'
    const rect = el.getBoundingClientRect()
    const height = card.offsetHeight || 0
    const at = placeCard(rect, { width: cardWidth(view), height }, { width: win.innerWidth, height: win.innerHeight })
    card.style.left = at.left + 'px'
    card.style.top = at.top + 'px'
    host = el
  }
  const onOver = event => {
    try {
      const el = hostOf(doc, event.target)
      if (el) {
        if (el !== host) show(el)
      } else if (host) {
        hide()
      }
    } catch (e) {
      console.warn('[lobby-buddy] rating card failed', e)
    }
  }
  const onOut = event => {
    if (host && hostOf(doc, event.relatedTarget) !== host) hide()
  }
  doc.addEventListener('mouseover', onOver, true)
  doc.addEventListener('mouseout', onOut, true)
  doc.addEventListener('mousedown', hide, true)
  // The writers replace an element whose card changed: drop a card whose element left the page.
  const timer = win.setInterval(() => {
    if (host && !host.isConnected) hide()
  }, CARD_POLL_MS)
  return {
    hide,
    stop: () => {
      win.clearInterval(timer)
      doc.removeEventListener('mouseover', onOver, true)
      doc.removeEventListener('mouseout', onOut, true)
      doc.removeEventListener('mousedown', hide, true)
      hide()
    }
  }
}
