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
  assert.equal(v.text, 'Rating 53')
  assert.equal(v.note, '')
  assert.equal(v.title, '20 games · Damage 60 · KP 55')
})

test('badgeView: few games adds a dim note; Simplified Chinese', () => {
  setLanguage('en')
  assert.equal(badgeView(ready(50, { mark: 'few' })).note, 'Few games')
  setLanguage('zh-Hans')
  const v = badgeView(ready(61, { mark: 'few' }))
  assert.deepEqual([v.text, v.tone, v.note], ['评分 61', 'high', '场次太少'])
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
  assert.equal(badgesOf(one.c)[0].children[0].textContent, 'Rating 70')
  assert.equal(badgesOf(one.c)[0].children[0].classes[0], 'rs-tone-high')
  assert.equal(badgesOf(two.c)[0].children[0].textContent, 'Rating 40')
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
  assert.equal(badgesOf(one.c)[0].children[0].textContent, 'Rating 55')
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
