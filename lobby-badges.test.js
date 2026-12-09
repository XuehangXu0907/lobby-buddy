import test from 'node:test'
import assert from 'node:assert/strict'
import { badgeView, startLobbyBadges, BADGE_CLASS } from './lobby-badges.js'
import { readBadgeMembers } from './index.js'
import { setLanguage } from './i18n.js'

const ready = (rating, extra = {}) => ({
  state: 'ready',
  rating: { rating, count: 20, mark: null, items: { damage: 60, kp: 55 }, ...extra }
})

test('badgeView: loading, failed and no games', () => {
  setLanguage('en')
  assert.equal(badgeView({ state: 'loading' }).text, '…')
  assert.equal(badgeView(undefined).text, '…')
  assert.equal(badgeView({ state: 'failed' }).text, 'Unavailable')
  const none = badgeView({ state: 'ready', rating: { rating: 50, mark: 'none' } })
  assert.deepEqual([none.text, none.tone], ['No games', null])
})

test('badgeView: rating text, tone boundaries and title', () => {
  setLanguage('en')
  for (const [value, tone] of [[44, 'low'], [45, 'mid'], [59, 'mid'], [60, 'high'], [53.4, 'mid']]) {
    assert.equal(badgeView(ready(value)).tone, tone, String(value))
  }
  const v = badgeView(ready(52.6))
  assert.equal(v.text, '53')
  assert.equal(v.label, 'RATING')
  assert.deepEqual(v.parts, [])
  assert.equal(v.note, '')
  assert.equal(v.title, '20 games · Damage 60 · KP 55')
})

test('badgeView: few games adds a dim note; Simplified Chinese', () => {
  setLanguage('en')
  assert.equal(badgeView(ready(50, { mark: 'few' })).note, 'Few games')
  setLanguage('zh-Hans')
  const v = badgeView(ready(61, { mark: 'few' }))
  assert.deepEqual([v.text, v.tone, v.note, v.label], ['61', 'high', '场次太少', '评分'])
  assert.equal(badgeView({ state: 'failed' }).text, '查不到')
  assert.equal(badgeView({ state: 'ready', rating: { mark: 'none' } }).text, '暂无战绩')
  setLanguage('en')
})

test('readBadgeMembers: only non-custom KIWI lobbies, humans only', () => {
  const members = [{ puuid: 'a', summonerId: 1 }, { puuid: 'b', summonerId: 2, isBot: true }]
  assert.deepEqual(readBadgeMembers({ gameConfig: { gameMode: 'KIWI', isCustom: false }, members }), [
    { puuid: 'a', summonerId: 1 }
  ])
  assert.equal(readBadgeMembers({ gameConfig: { gameMode: 'KIWI', isCustom: true }, members }), null)
  assert.equal(readBadgeMembers({ gameConfig: { gameMode: 'ARAM', isCustom: false }, members }), null)
  assert.equal(readBadgeMembers(null), null)
})

// --- glue against a tiny fake DOM

function node(tag, classes = []) {
  const n = {
    tag,
    classes: [...classes],
    attrs: {},
    style: {},
    children: [],
    parentNode: null,
    isConnected: true,
    textContent: '',
    id: '',
    set className(v) {
      n.classes = String(v).split(' ')
    },
    get firstChild() {
      return n.children[0] || null
    },
    getAttribute: k => (k in n.attrs ? n.attrs[k] : null),
    setAttribute(k, v) {
      n.attrs[k] = v
    },
    appendChild(c) {
      if (c.parentNode) c.parentNode.children = c.parentNode.children.filter(x => x !== c)
      c.parentNode = n
      n.children.push(c)
      return c
    },
    removeChild(c) {
      n.children = n.children.filter(x => x !== c)
      c.parentNode = null
    },
    remove() {
      if (n.parentNode) n.parentNode.children = n.parentNode.children.filter(x => x !== n)
      n.parentNode = null
      n.isConnected = false
    },
    closest(sel) {
      for (let x = n; x; x = x.parentNode) if (x.tag === sel) return x
      return null
    },
    querySelectorAll(sel) {
      const [tg, ...cls] = sel.split('.')
      const out = []
      const walk = x => {
        for (const c of x.children) {
          if ((!tg || c.tag === tg) && cls.every(k => c.classes.includes(k))) out.push(c)
          walk(c)
        }
      }
      walk(n)
      return out
    },
    querySelector: sel => n.querySelectorAll(sel)[0] || null
  }
  return n
}

function fakeClient() {
  const root = node('html')
  const head = node('head')
  const body = node('body')
  root.appendChild(head)
  root.appendChild(body)
  const doc = {
    head,
    body,
    createElement: tag => {
      const n = node(tag)
      n.ownerDocument = doc
      return n
    },
    querySelectorAll: sel => root.querySelectorAll(sel),
    querySelector: sel => root.querySelector(sel)
  }
  const banner = (attrs) => {
    const b = node('lol-regalia-parties-v2-element')
    Object.assign(b.attrs, attrs)
    const c = node('div', ['player-identity-container'])
    b.appendChild(c)
    body.appendChild(b)
    return { b, c }
  }
  const win = { setInterval: () => 1, clearInterval: () => {} }
  return { doc, body, banner, win }
}

const badgesOf = c => c.querySelectorAll('.' + BADGE_CLASS)
// The text of every child of the badge, a part's two spans joined.
const textsOf = badge =>
  badge.children.map(ch => (ch.children.length ? ch.children.map(x => x.textContent).join('') : ch.textContent))

test('glue: one badge per mapped banner, puuid first then summoner-id', () => {
  setLanguage('en')
  const { doc, banner, win } = fakeClient()
  const one = banner({ puuid: 'a' })
  const two = banner({ 'summoner-id': '22' })
  const three = banner({ puuid: 'zz' })
  const infos = { a: ready(70), b: ready(40) }
  startLobbyBadges({
    doc,
    win,
    getMembers: () => [{ puuid: 'a', summonerId: 1 }, { puuid: 'b', summonerId: 22 }],
    getInfo: id => infos[id]
  })
  assert.equal(badgesOf(one.c).length, 1)
  assert.deepEqual(textsOf(badgesOf(one.c)[0]), ['RATING', '70'])
  assert.equal(badgesOf(one.c)[0].children[1].classes[0], 'rs-tone-high')
  assert.deepEqual(textsOf(badgesOf(two.c)[0]), ['RATING', '40'])
  assert.equal(badgesOf(three.c).length, 0)
  assert.equal(one.c.style.position, 'relative')
  assert.equal(badgesOf(one.c)[0].getAttribute('title'), '20 games · Damage 60 · KP 55')
})

test('glue: unchanged view is not rewritten, a changed one is', () => {
  const { doc, banner, win } = fakeClient()
  const one = banner({ puuid: 'a' })
  let info = { state: 'loading' }
  const view = startLobbyBadges({ doc, win, getMembers: () => [{ puuid: 'a' }], getInfo: () => info })
  const first = badgesOf(one.c)[0]
  assert.equal(first.children[0].textContent, '…')
  view.tick()
  assert.equal(badgesOf(one.c)[0], first)
  info = ready(55)
  view.tick()
  assert.equal(badgesOf(one.c).length, 1)
  assert.deepEqual(textsOf(badgesOf(one.c)[0]), ['RATING', '55'])
})

test('glue: badge is removed when the member leaves or the lobby is not eligible', () => {
  const { doc, banner, win } = fakeClient()
  const one = banner({ puuid: 'a' })
  let members = [{ puuid: 'a' }]
  const view = startLobbyBadges({ doc, win, getMembers: () => members, getInfo: () => ready(50) })
  assert.equal(badgesOf(one.c).length, 1)
  members = [{ puuid: 'other' }]
  view.tick()
  assert.equal(badgesOf(one.c).length, 0)
  members = [{ puuid: 'a' }]
  view.tick()
  assert.equal(badgesOf(one.c).length, 1)
  members = null
  view.tick()
  assert.equal(badgesOf(one.c).length, 0)
})

test('glue: nothing is added when there are no members (custom or other mode)', () => {
  const { doc, banner, win } = fakeClient()
  const one = banner({ puuid: 'a' })
  startLobbyBadges({ doc, win, getMembers: () => null, getInfo: () => ready(50) })
  assert.equal(badgesOf(one.c).length, 0)
  assert.equal(one.c.style.position, undefined)
})

const rich = (kda, champions, extra = {}) => ({
  state: 'ready',
  rating: { rating: 52.6, count: 20, mark: null, items: { damage: 60 }, kda, champions, ...extra }
})
const KDA = { kills: 20, deaths: 10, assists: 14, games: 4 }

test('badgeView: KDA and play style parts, only the known ones, and the tooltip lines', () => {
  setLanguage('en')
  const type = { 1: 'melee', 2: 'ranged' }
  const full = badgeView(rich(KDA, { 1: 3, 2: 1 }), { typeOf: id => type[id] })
  assert.deepEqual(full.parts, [{ label: 'KDA', value: '3.4' }, { label: '', value: 'Frontline' }])
  assert.equal(
    full.title,
    '20 games · Damage 60\nKDA 5.0 / 2.5 / 3.5 (avg per game)\nFrontline 75% · Ranged 25% (4 games)'
  )
  const noType = badgeView(rich(KDA, { 1: 3, 2: 1 }))
  assert.deepEqual(noType.parts, [{ label: 'KDA', value: '3.4' }])
  const none = badgeView(rich({ kills: 0, deaths: 0, assists: 0, games: 0 }, {}))
  assert.deepEqual(none.parts, [])
  // The row score (bare) carries neither label, parts nor extra tooltip lines.
  const bare = badgeView(rich(KDA, { 1: 3 }), { bare: true, typeOf: () => 'melee' })
  assert.deepEqual([bare.label, bare.parts, bare.title], ['', [], '20 games · Damage 60'])
  setLanguage('zh-Hans')
  assert.deepEqual(badgeView(rich(KDA, { 1: 4 }), { typeOf: () => 'ranged' }).parts, [
    { label: 'KDA', value: '3.4' },
    { label: '', value: '远程' }
  ])
  setLanguage('en')
})

test('glue: one line, rating then KDA then style, separators between, values in their own spans', () => {
  setLanguage('en')
  const { doc, banner, win } = fakeClient()
  const one = banner({ puuid: 'a' })
  let types = {}
  const view = startLobbyBadges({
    doc,
    win,
    getMembers: () => [{ puuid: 'a' }],
    getInfo: () => rich(KDA, { 1: 3, 2: 1 }),
    getType: id => types[id]
  })
  const badge = () => badgesOf(one.c)[0]
  assert.deepEqual(textsOf(badge()), ['RATING', '53', '·', 'KDA 3.4'])
  types = { 1: 'melee', 2: 'ranged' }
  view.tick()
  assert.deepEqual(textsOf(badge()), ['RATING', '53', '·', 'KDA 3.4', '·', 'Frontline'])
  assert.equal(badgesOf(one.c).length, 1)
  const kdaPart = badge().children[3]
  assert.deepEqual(kdaPart.children.map(c => [c.textContent, c.classes[0] || '']), [['KDA ', ''], ['3.4', 'rs-val']])
  assert.equal(badge().children[2].classes[0], 'rs-sep')
  assert.ok(badge().getAttribute('title').includes('Frontline 75% · Ranged 25% (4 games)'))
})

test('glue: states without a rating show only the dim text, few games is a dim suffix', () => {
  setLanguage('en')
  const { doc, banner, win } = fakeClient()
  const one = banner({ puuid: 'a' })
  let info = { state: 'loading' }
  const view = startLobbyBadges({ doc, win, getMembers: () => [{ puuid: 'a' }], getInfo: () => info })
  for (const [next, want] of [
    [{ state: 'loading' }, ['…']],
    [{ state: 'failed' }, ['Unavailable']],
    [{ state: 'ready', rating: { mark: 'none', rating: 50 } }, ['No games']],
    [rich(KDA, {}, { mark: 'few' }), ['RATING', '53', 'Few games', '·', 'KDA 3.4']]
  ]) {
    info = next
    view.tick()
    assert.deepEqual(textsOf(badgesOf(one.c)[0]), want)
  }
  assert.equal(badgesOf(one.c)[0].children[2].classes.includes('rs-dim'), true)
})

test('badge CSS: one-line plate with hairlines, centred at the top, in the client fonts', () => {
  const { doc, banner, win } = fakeClient()
  banner({ puuid: 'a' })
  startLobbyBadges({ doc, win, getMembers: () => [{ puuid: 'a' }], getInfo: () => ready(50) })
  const css = doc.head.children.map(n => n.textContent).join('')
  for (const piece of [
    'top:10px;left:50%;transform:translateX(-50%)',
    'align-items:baseline;gap:0;padding:3px 16px 4px;white-space:nowrap',
    'radial-gradient(ellipse at center,rgba(1,10,19,.92) 40%,rgba(1,10,19,.6) 75%,rgba(1,10,19,0) 100%)',
    '.rs-lobby-badge::before{',
    '.rs-lobby-badge::after{',
    'rgba(200,170,110,.9)',
    'pointer-events:auto',
    'var(--font-display, "LoL Display", serif)',
    'var(--font-body, "LoL Body", sans-serif)',
    'font-size:16px;font-weight:700',
    'font-size:9.5px;font-weight:600;color:#a09b8c;text-transform:uppercase',
    '.rs-sep{margin:0 6px;font-size:11px;font-weight:600;color:#785a28}',
    '.rs-val{color:#f0e6d2}'
  ]) {
    assert.ok(css.includes(piece), piece)
  }
  assert.ok(!css.includes('border:1px solid'))
})
