import test from 'node:test'
import assert from 'node:assert/strict'
import {
  readChampSelectTeam,
  startChampSelectBadges,
  CS_BADGE_CLASS,
  CS_PICKS_CLASS,
  CS_SCORE_OFFSET,
  CS_PICKS_GAP,
  CS_PICKS_WIDTH,
  csPicksView
} from './champ-select-badges.js'
import { cardOf } from './rating-card.js'
import { isMayhemFlow, shownBadgeMembers } from './index.js'
import { setLanguage } from './i18n.js'

const ready = (rating, extra = {}) => ({
  state: 'ready',
  rating: { rating, count: 20, mark: null, items: { damage: 60, kp: 55 }, ...extra }
})

test('readChampSelectTeam: own team with puuids and shown names, the local player marked', () => {
  const session = {
    localPlayerCellId: 2,
    myTeam: [
      { cellId: 0, puuid: 'a', gameName: ' Ann ', nameVisibilityType: 'VISIBLE' },
      { cellId: 1, puuid: '', gameName: '', nameVisibilityType: 'VISIBLE' },
      { cellId: 2, puuid: 'me', gameName: 'King Qube', nameVisibilityType: 'VISIBLE' },
      { cellId: 3, puuid: 'h', gameName: '', nameVisibilityType: 'HIDDEN' },
      null
    ]
  }
  assert.deepEqual(readChampSelectTeam(session), [
    { puuid: 'a', name: 'Ann', self: false },
    { puuid: 'me', name: 'King Qube', self: true }
  ])
  assert.equal(readChampSelectTeam(null), null)
  assert.equal(readChampSelectTeam({}), null)
})

test('isMayhemFlow and shownBadgeMembers', () => {
  assert.equal(isMayhemFlow({ gameData: { queue: { gameMode: 'KIWI' } } }), true)
  assert.equal(isMayhemFlow({ gameData: { queue: { gameMode: 'ARAM' } } }), false)
  assert.equal(isMayhemFlow(null), false)
  assert.equal(shownBadgeMembers(null, null), null)
  assert.deepEqual(
    shownBadgeMembers([{ puuid: 'a' }, { puuid: 'b' }], [{ puuid: 'b', name: 'B' }, { puuid: 'c', name: 'C' }]).map(m => m.puuid),
    ['a', 'b', 'c']
  )
  assert.deepEqual(shownBadgeMembers(null, [{ puuid: 'c' }]).map(m => m.puuid), ['c'])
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
    textContent: '',
    id: '',
    set className(v) {
      n.classes = String(v).split(' ')
    },
    get classList() {
      return { contains: k => n.classes.includes(k) }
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

// The client's champ select team column with rows: the row's text block
// (champion name over summoner name) sits 126 px in and 24 px down, as measured.
function fakeChampSelect() {
  const root = node('html')
  const head = node('head')
  const body = node('body')
  root.appendChild(head)
  root.appendChild(body)
  const doc = {
    head,
    body,
    createElement: tag => node(tag),
    querySelectorAll: sel => root.querySelectorAll(sel),
    querySelector: sel => root.querySelector(sel)
  }
  const column = node('div', ['summoner-array', 'your-party'])
  body.appendChild(column)
  const row = (name, { self = false, top = 256 } = {}) => {
    const r = node('div', ['summoner-object', 'left', ...(self ? ['is-self'] : [])])
    const details = node('div', ['player-details'])
    const label = node('div', ['player-name-wrapper'])
    label.textContent = name
    details.appendChild(label)
    r.appendChild(details)
    r.getBoundingClientRect = () => ({ left: 1, top, width: 320, height: 78 })
    details.getBoundingClientRect = () => ({ left: 127, top: top + 24, bottom: top + 54, width: 156, height: 30 })
    column.appendChild(r)
    return r
  }
  const win = { setInterval: () => 1, clearInterval: () => {}, getComputedStyle: () => ({ position: 'relative' }) }
  return { doc, column, row, win }
}

const own = (r, cls) => r.querySelectorAll('.' + cls)

test('glue: the own row by its self mark, teammates by their shown name, ambiguous or unknown names skipped', () => {
  setLanguage('en')
  const { doc, row, win } = fakeChampSelect()
  const me = row('King Qube', { self: true })
  // The client wraps names in invisible marks.
  const ann = row('\u2066Ann\u2069\u200e')
  const twin1 = row('Twin')
  const stranger = row('Nobody')
  const empty = row('')
  const team = [
    { puuid: 'me', name: 'King Qube', self: true },
    { puuid: 'a', name: 'ann', self: false },
    { puuid: 't1', name: 'Twin', self: false },
    { puuid: 't2', name: 'Twin', self: false }
  ]
  const infos = { me: ready(61), a: ready(40) }
  startChampSelectBadges({ doc, win, getTeam: () => team, getInfo: id => infos[id] })
  const scoreOf = r => own(r, CS_BADGE_CLASS).map(b => b.children.map(c => c.textContent).join(' '))
  assert.deepEqual(scoreOf(me), ['RATING 61'])
  assert.deepEqual(scoreOf(ann), ['RATING 40'])
  for (const r of [twin1, stranger, empty]) assert.equal(own(r, CS_BADGE_CLASS).length, 0)
  assert.ok(cardOf(own(me, CS_BADGE_CLASS)[0]))
})

test('glue: score above the text block, icons under it, left-aligned, inside the row', () => {
  const { doc, row, win } = fakeChampSelect()
  const me = row('King Qube', { self: true })
  win.getComputedStyle = () => ({ position: 'static' })
  const info = ready(55, { championStats: { 7: { games: 4, wins: 3, last: 0 } } })
  startChampSelectBadges({ doc, win, getTeam: () => [{ puuid: 'me', name: 'King Qube', self: true }], getInfo: () => info })
  const [badge] = own(me, CS_BADGE_CLASS)
  const [box] = own(me, CS_PICKS_CLASS)
  assert.equal(badge.parentNode, me)
  assert.equal(box.parentNode, me)
  assert.deepEqual([badge.style.left, badge.style.top], ['126px', 24 + CS_SCORE_OFFSET + 'px'])
  assert.deepEqual([box.style.left, box.style.top], ['126px', 54 + CS_PICKS_GAP + 'px'])
  assert.ok(24 + CS_SCORE_OFFSET >= 0, 'the score stays inside the row')
  assert.equal(me.style.position, 'relative')
  // Same look as the lobby, laid out for the row: left-aligned, groups in one line.
  const css = doc.head.children.map(n => n.textContent).join('')
  assert.ok(css.includes(`.${CS_BADGE_CLASS}{left:0;transform:none}`))
  assert.ok(css.includes(`width:${CS_PICKS_WIDTH}px`))
  assert.ok(css.includes(`.${CS_PICKS_CLASS} .rs-pick-group{flex-direction:row`))
  assert.ok(css.includes(`.${CS_PICKS_CLASS} .rs-pick{display:flex;flex-direction:column;align-items:center;width:20px;pointer-events:auto}`))
  assert.ok(126 + CS_PICKS_WIDTH <= 320, 'the icons stay inside the 320 px row')
  // No captions here, so the 18 px icons end inside the 78 px row.
  assert.ok(css.includes(`.${CS_PICKS_CLASS} .rs-pick-cap{display:none}`))
  assert.ok(54 + CS_PICKS_GAP + 18 <= 78)
})

test('champ select icons: most played only, nothing when a player has none', () => {
  setLanguage('zh-Hans')
  const { doc, row, win } = fakeChampSelect()
  const me = row('King Qube', { self: true })
  let info = ready(55, { championStats: { 7: { games: 4, wins: 4, last: 0 }, 8: { games: 3, wins: 3, last: 1 } } })
  const view = startChampSelectBadges({ doc, win, getTeam: () => [{ puuid: 'me', name: 'King Qube', self: true }], getInfo: () => info })
  const [box] = own(me, CS_PICKS_CLASS)
  assert.equal(box.children.length, 1)
  assert.deepEqual(box.children[0].classes, ['rs-pick-group', 'rs-pick-most'])
  assert.equal(box.children[0].children[0].textContent, '常用')
  // Only a best win rate group would be left: no icons at all.
  info = ready(55, { championStats: {} })
  view.tick()
  assert.equal(own(me, CS_PICKS_CLASS).length, 0)
  assert.equal(csPicksView(null), null)
  assert.equal(csPicksView({ rows: [{ key: 'best', icons: [] }] }), null)
  setLanguage('en')
})

test('glue: updates in place, and everything goes when the team does', () => {
  const { doc, row, win } = fakeChampSelect()
  const me = row('King Qube', { self: true })
  let team = [{ puuid: 'me', name: 'King Qube', self: true }]
  let info = { state: 'loading' }
  const view = startChampSelectBadges({ doc, win, getTeam: () => team, getInfo: () => info })
  const first = own(me, CS_BADGE_CLASS)[0]
  assert.equal(first.children[0].textContent, '…')
  view.tick()
  assert.equal(own(me, CS_BADGE_CLASS)[0], first)
  info = ready(52, { championStats: { 7: { games: 3, wins: 2, last: 0 } } })
  view.tick()
  assert.equal(own(me, CS_BADGE_CLASS).length, 1)
  assert.notEqual(own(me, CS_BADGE_CLASS)[0], first)
  assert.equal(own(me, CS_PICKS_CLASS).length, 1)
  team = null
  view.tick()
  assert.equal(own(me, CS_BADGE_CLASS).length, 0)
  assert.equal(own(me, CS_PICKS_CLASS).length, 0)
})

test('glue: nothing at all outside champ select', () => {
  const { doc, row, win } = fakeChampSelect()
  row('King Qube', { self: true })
  startChampSelectBadges({ doc, win, getTeam: () => null, getInfo: () => ready(50) })
  assert.equal(doc.head.children.length, 0)
  assert.equal(doc.querySelectorAll('.' + CS_BADGE_CLASS).length, 0)
})
