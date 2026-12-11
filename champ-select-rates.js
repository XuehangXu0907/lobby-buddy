// ARAM Mayhem win and pick rates in champion select: a line under each
// champion card to pick from, and a win rate tag on the bench and team
// portraits, with both rates and the source on hover. The numbers are
// winrates.json in this plugin's folder: the lobby-buddy-data repository's
// daily job computes the file from its resg.top mirror and publishes it on its
// data release, and Leagueforge downloads it next to this module (inside the
// client a GitHub release cannot be read: no CORS header). The hover card
// names the source the file gives (sourceOf), so the data can change source
// without a plugin release. createRatesFeed reads only that local file, never
// the network. Without it, or outside an ARAM Mayhem champion select, nothing
// shows.
//
// championOfUrl, rateTone, sourceOf and rateView are pure; createRatesFeed
// takes its fetch, store and clock; startChampSelectRates is the DOM glue.

import { watchDom } from './dom-watch.js'
import { setCard } from './rating-card.js'
import { t } from './i18n.js'

export const RATE_CLASS = 'rs-rate'
export const LINE_CLASS = 'rs-rate-line'
export const RATES_STYLE_ID = 'lobby-buddy-rates-style'
export const RATES_POLL_MS = 500
// The file Leagueforge writes next to this module; Pengu serves the plugin's
// folder at https://plugins/<folder>/.
export const RATES_URL = new URL('./winrates.json', import.meta.url).href
// Where versions up to 1.5.3 kept a copy fetched from GitHub; it is removed
// and never read.
export const RATES_KEY = 'lobby-buddy/champion-rates'
// Fewer champions than this is not a usable table.
const MIN_CHAMPIONS = 100

export const validRates = data =>
  Boolean(
    data &&
      typeof data === 'object' &&
      data.champions &&
      typeof data.champions === 'object' &&
      Object.keys(data.champions).length >= MIN_CHAMPIONS
  )

// The rates in the plugin's folder, read again on every refresh (at client
// start and on entering a Mayhem champion select), so a file Leagueforge
// replaced shows at the next champion select. No file, an unusable file or a
// failed read means no rates: nothing else is ever used. Returns
// { get, refresh }: get() is the current data or null; refresh() never rejects
// and resolves to it.
export function createRatesFeed({ fetchFn, store, now = Date.now, url = RATES_URL }) {
  try {
    if (store && typeof store.remove === 'function') store.remove(RATES_KEY)
  } catch (e) {
    // An old copy that stays in the store is never read anyway.
  }
  let data = null
  let pending = null
  async function read() {
    try {
      // Pengu lets the client cache files other than scripts for a year: the
      // time query and no-store read the file as it is on disk now.
      const res = await fetchFn(`${url}?t=${now()}`, { cache: 'no-store' })
      if (!res || !res.ok) {
        data = null // 404 until Leagueforge has written it
        return data
      }
      const table = await res.json()
      data = validRates(table) ? table : null
      if (!data) console.warn('[lobby-buddy] champion rates file is not a rates table')
    } catch (e) {
      data = null
      console.warn('[lobby-buddy] champion rates read failed', e && e.message ? e.message : e)
    }
    return data
  }
  function refresh() {
    if (!pending) pending = read().finally(() => (pending = null))
    return pending
  }
  return { get: () => data, refresh }
}

// The client's champion select, as measured: the cards to pick from (layers
// of a champion-card-component), the bench items and the team rows' icons.
const CARD_PART = 'champion-card-component'
const PICK_LAYER = '.champion-card-component-champion-layer-1'
const BENCH_ITEM = '.champion-bench-item'
const BENCH_PICTURE = '.bench-champion-background'
const ROW_ICON = '.champion-icon-container'
const ROW_PICTURE = '.portrait-icon'

const BODY_FONT = 'var(--font-body, "LoL Body", sans-serif)'
const TONES =
  `.${RATE_CLASS}.rs-tone-high,.${LINE_CLASS} .rs-tone-high{color:#0ac8b9}` +
  `.${RATE_CLASS}.rs-tone-mid,.${LINE_CLASS} .rs-tone-mid{color:#c8aa6e}` +
  `.${RATE_CLASS}.rs-tone-low,.${LINE_CLASS} .rs-tone-low{color:#e84057}`
const RATES_CSS =
  `.${RATE_CLASS}{position:absolute;left:50%;bottom:-3px;transform:translateX(-50%);z-index:2;` +
  'box-sizing:border-box;padding:0 3px;border:1px solid #785a28;border-radius:2px;background:rgba(1,10,19,.92);' +
  `font-family:${BODY_FONT};font-size:10px;font-weight:700;line-height:12px;white-space:nowrap;pointer-events:auto}` +
  `.${LINE_CLASS}{position:absolute;left:50%;top:100%;margin-top:8px;transform:translateX(-50%);z-index:2;` +
  `font-family:${BODY_FONT};font-size:12px;line-height:16px;white-space:nowrap;color:#a09b8c;` +
  'text-shadow:0 1px 2px rgba(0,0,0,.95),0 0 4px rgba(0,0,0,.8);pointer-events:auto}' +
  `.${LINE_CLASS} .rs-rate-v{margin-left:4px;font-weight:700;color:#f0e6d2}` +
  `.${LINE_CLASS} .rs-rate-sep{margin:0 6px;color:#5b5a56}` +
  TONES

// Teal from 52 %, red under 48 %, gold around the average.
export const rateTone = win => (win >= 52 ? 'high' : win < 48 ? 'low' : 'mid')

// The champion a picture URL shows: { id } from an icon, tile or splash path,
// { alias } (lowercased) from a game asset path .../Characters/<Alias>/...,
// or null.
export function championOfUrl(url) {
  const s = String(url || '')
  const id = /champion-(?:icons|tiles|splashes)\/(\d+)/i.exec(s)
  if (id) return { id: Number(id[1]) }
  const alias = /\/characters\/([a-z0-9]+)\//i.exec(s)
  return alias ? { alias: alias[1].toLowerCase() } : null
}

const percent = n => n.toFixed(1) + '%'

// Where the file says its numbers come from: the host of its url (without
// www.), else its source name, else ''. Files written by Hexdata's job carry
// https://hexdata.com.cn/heroes, so they still show hexdata.com.cn.
export function sourceOf(data) {
  const url = data && typeof data.url === 'string' ? data.url : ''
  try {
    const parsed = new URL(url)
    const host = /^https?:$/.test(parsed.protocol) ? parsed.hostname.replace(/^www\./, '') : ''
    if (host) return host
  } catch (e) {
    // Not a url: fall back to the source name.
  }
  return data && typeof data.source === 'string' ? data.source.trim() : ''
}

// What one champion shows, or null without its rates: { win, pick, tone, card },
// win and pick as texts ('58.6%'), card the hover card (see rating-card.js).
// data is the winrates.json table; name the champion's name, if known.
export function rateView(data, id, name) {
  const c = data && data.champions ? data.champions[id] : null
  if (!c || !Number.isFinite(c.win) || !Number.isFinite(c.pick)) return null
  const tone = rateTone(c.win)
  const win = percent(c.win)
  const pick = percent(c.pick)
  const source = sourceOf(data)
  return {
    win,
    pick,
    tone,
    card: {
      kind: 'champion',
      title: name || '',
      // Patch and data date (MM-DD), so a refresh that stopped working shows.
      sub: [data.patch ? t('ratePatch', { patch: data.patch }) : '', /^\d{4}-\d{2}-\d{2}$/.test(data.date || '') ? data.date.slice(5) : '']
        .filter(Boolean)
        .join(' · '),
      rows: [
        { label: t('champRate'), value: win, tone },
        { label: t('ratePickRate'), value: pick, tone: null },
        ...(source ? [{ label: t('rateSource'), value: source, tone: null }] : [])
      ]
    }
  }
}

const hasClass = (el, cls) => Boolean(el && el.classList && el.classList.contains(cls))

// The outermost element of the champion card a picture layer belongs to.
function cardOfLayer(layer) {
  let host = null
  for (let n = layer; n && typeof n.className === 'string' && n.className.includes(CARD_PART); n = n.parentNode) host = n
  return host
}

// Writes the rates of champion select's pictures. getData() is the loaded
// rates or null; isOn() whether this is an ARAM Mayhem champion select;
// getName(id) a champion's name; idOfAlias(alias) a champion's id by alias.
// Returns { tick, stop }.
export function startChampSelectRates({ doc, win, getData, isOn, getName, idOfAlias }) {
  let style = null
  const ensureStyle = () => {
    if (style && style.isConnected !== false && style.parentNode) return
    style = doc.getElementById ? doc.getElementById(RATES_STYLE_ID) : null
    if (!style) {
      style = doc.createElement('style')
      style.id = RATES_STYLE_ID
      style.textContent = RATES_CSS
      ;(doc.head || doc.body).appendChild(style)
    }
  }
  const pictureUrl = el => {
    if (!el) return ''
    if (el.tagName === 'IMG') return el.getAttribute('src') || ''
    const computed = win.getComputedStyle(el)
    return (computed && computed.backgroundImage) || ''
  }
  const idAt = el => {
    const c = championOfUrl(pictureUrl(el))
    if (!c) return null
    if (c.id) return c.id
    const id = idOfAlias ? idOfAlias(c.alias) : undefined
    return Number.isFinite(id) ? id : null
  }
  const viewAt = (data, el) => {
    const id = idAt(el)
    return id ? rateView(data, id, getName ? getName(id) : undefined) : null
  }
  const span = (parent, className, text) => {
    const s = doc.createElement('span')
    s.className = className
    s.textContent = text
    parent.appendChild(s)
  }
  const fillLine = (el, view) => {
    el.className = LINE_CLASS
    span(el, '', t('rateWin'))
    span(el, 'rs-rate-v rs-tone-' + view.tone, view.win)
    span(el, 'rs-rate-sep', '·')
    span(el, '', t('ratePick'))
    span(el, 'rs-rate-v', view.pick)
  }
  const fillTag = (el, view) => {
    el.className = RATE_CLASS + ' rs-tone-' + view.tone
    el.textContent = view.win
  }
  // Our element of class cls in host, written for view (rewritten only when it changed).
  const place = (host, cls, view, fill) => {
    const computed = win.getComputedStyle(host)
    if (computed && computed.position === 'static') host.style.position = 'relative'
    let el = (host.children ? Array.from(host.children) : []).find(c => hasClass(c, cls)) || null
    if (!el) {
      el = doc.createElement('div')
      el.className = cls
      host.appendChild(el)
    }
    const sig = JSON.stringify(view)
    if (el.getAttribute('data-sig') !== sig) {
      while (el.firstChild) el.removeChild(el.firstChild)
      el.textContent = ''
      fill(el, view)
      el.setAttribute('data-sig', sig)
      setCard(el, view.card)
    }
    return el
  }
  const tick = () => {
    const keep = new Set()
    const data = isOn() ? getData() : null
    if (data && data.champions) {
      ensureStyle()
      for (const layer of doc.querySelectorAll(PICK_LAYER)) {
        const host = cardOfLayer(layer)
        const view = host ? viewAt(data, layer) : null
        if (view) keep.add(place(host, LINE_CLASS, view, fillLine))
      }
      for (const item of doc.querySelectorAll(BENCH_ITEM)) {
        const view = viewAt(data, item.querySelector(BENCH_PICTURE))
        if (view) keep.add(place(item, RATE_CLASS, view, fillTag))
      }
      for (const icon of doc.querySelectorAll(ROW_ICON)) {
        const view = viewAt(data, icon.querySelector(ROW_PICTURE))
        if (view) keep.add(place(icon, RATE_CLASS, view, fillTag))
      }
    }
    for (const cls of [RATE_CLASS, LINE_CLASS]) {
      for (const el of Array.from(doc.querySelectorAll('.' + cls))) if (!keep.has(el)) el.remove()
    }
  }
  const safeTick = () => {
    try {
      tick()
    } catch (e) {
      console.warn('[lobby-buddy] champion rates failed', e)
    }
  }
  const timer = win.setInterval(safeTick, RATES_POLL_MS)
  const unwatch = watchDom(win, doc, safeTick)
  safeTick()
  return {
    tick: safeTick,
    stop: () => {
      win.clearInterval(timer)
      unwatch()
      for (const cls of [RATE_CLASS, LINE_CLASS]) for (const el of Array.from(doc.querySelectorAll('.' + cls))) el.remove()
    }
  }
}
