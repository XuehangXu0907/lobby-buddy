import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cardView,
  placeCard,
  renderCard,
  setCard,
  cardOf,
  cardSignature,
  startRatingCard,
  toneOf,
  cardWidth,
  CARD_ID,
  CARD_STYLE_ID
} from './rating-card.js'
import { setLanguage } from './i18n.js'

const ITEMS = { damage: 69.4, kp: 52, taken: 62, cc: 37, protect: 20, win: 47, structures: 54, minions: 69 }
const ready = (extra = {}) => ({
  state: 'ready',
  rating: {
    rating: 52.4,
    count: 50,
    mark: null,
    items: ITEMS,
    kda: { kills: 815, deaths: 665, assists: 1075, games: 50 },
    champions: { 1: 32, 2: 18 },
    ...extra
  }
})
const typeOf = id => ({ 1: 'melee', 2: 'ranged' })[id]

test('toneOf: the rating bands', () => {
  assert.deepEqual([44, 45, 59, 60].map(toneOf), ['low', 'mid', 'mid', 'high'])
})

test('cardView: header, the eight items in order with tones, KDA and play style', () => {
  setLanguage('zh-Hans')
  const v = cardView(ready(), typeOf)
  assert.deepEqual([v.label, v.rating, v.tone, v.sub], ['评分', 52, 'mid', '近 50 场匹配 · 50 为平均'])
  assert.deepEqual(
    v.items.map(i => [i.label, i.value, i.tone]),
    [
      ['输出', 69, 'high'],
      ['参团', 52, 'mid'],
      ['承伤', 62, 'high'],
      ['控制', 37, 'low'],
      ['保护', 20, 'low'],
      ['胜负', 47, 'mid'],
      ['推塔', 54, 'mid'],
      ['补刀', 69, 'high']
    ]
  )
  assert.deepEqual(v.kda, { label: '场均 KDA', text: '16.3 / 13.3 / 21.5' })
  assert.deepEqual(v.style, { front: 64, frontText: '前排 64%', rangedText: '远程 36%' })
  setLanguage('en')
})

test('cardView: every language has its own words', () => {
  const want = {
    en: ['RATING', 'Last 50 matchmade games · 50 = average', 'Damage', 'Avg KDA', 'Frontline 64%', 'Ranged 36%'],
    'zh-Hant': ['評分', '近 50 場配對 · 50 為平均', '輸出', '場均 KDA', '前排 64%', '遠程 36%'],
    ko: ['점수', '최근 매칭 50판 · 50 = 평균', '딜량', '판당 평균 KDA', '근접 64%', '원거리 36%']
  }
  for (const [lang, words] of Object.entries(want)) {
    setLanguage(lang)
    const v = cardView(ready(), typeOf)
    assert.deepEqual([v.label, v.sub, v.items[0].label, v.kda.label, v.style.frontText, v.style.rangedText], words, lang)
  }
  setLanguage('en')
})

test('cardView: only what is known; few games in the header; nothing without a rating', () => {
  setLanguage('en')
  const noStyle = cardView(ready(), () => undefined)
  assert.equal(noStyle.style, null)
  assert.equal(noStyle.items.length, 8)
  const few = cardView(ready({ mark: 'few', count: 3, items: { damage: 40 }, kda: { games: 0 } }), typeOf)
  assert.equal(few.sub, 'Last 3 matchmade games · Few games · 50 = average')
  assert.deepEqual([few.items.length, few.kda], [1, null])
  const onlyKda = cardView(ready({ items: {}, champions: {} }), typeOf)
  assert.deepEqual([onlyKda.items, onlyKda.sub, onlyKda.style], [[], 'Last 50 matchmade games', null])
  for (const none of [
    undefined,
    { state: 'loading' },
    { state: 'failed' },
    { state: 'ready', rating: { mark: 'none' } },
    ready({ items: {}, kda: null, champions: {} })
  ]) {
    assert.equal(cardView(none, typeOf), null)
  }
})

test('cardSignature changes with the content and the language', () => {
  setLanguage('en')
  const en = cardSignature(cardView(ready(), typeOf))
  assert.equal(cardSignature(cardView(ready(), typeOf)), en)
  assert.notEqual(cardSignature(cardView(ready({ rating: 61 }), typeOf)), en)
  setLanguage('zh-Hans')
  assert.notEqual(cardSignature(cardView(ready(), typeOf)), en)
  setLanguage('en')
  assert.equal(cardSignature(null), '')
})

test('placeCard: under the element, above when it does not fit, always inside the window', () => {
  const viewport = { width: 1280, height: 720 }
  const size = { width: 264, height: 160 }
  assert.deepEqual(placeCard({ left: 500, right: 560, top: 100, bottom: 116 }, size, viewport), { left: 398, top: 122 })
  // Near the bottom: above.
  assert.deepEqual(placeCard({ left: 500, right: 560, top: 640, bottom: 656 }, size, viewport), { left: 398, top: 474 })
  // Near the left and right edges: kept 8 px in.
  assert.equal(placeCard({ left: 0, right: 20, top: 100, bottom: 116 }, size, viewport).left, 8)
  assert.equal(placeCard({ left: 1260, right: 1280, top: 100, bottom: 116 }, size, viewport).left, 1008)
  // Fits neither below nor above: stays below, not above the window top.
  assert.equal(placeCard({ left: 500, right: 560, top: 60, bottom: 700 }, size, { width: 1280, height: 720 }).top, 706)
})

// --- a tiny fake DOM

function node(tag) {
  const n = {
    tag,
    id: '',
    className: '',
    textContent: '',
    style: {},
    children: [],
    parentNode: null,
    get isConnected() {
      let x = n
      while (x.parentNode) x = x.parentNode
      return x.root === true
    },
    get firstChild() {
      return n.children[0] || null
    },
    appendChild(c) {
      if (c.parentNode) c.parentNode.removeChild(c)
      c.parentNode = n
      n.children.push(c)
      return c
    },
    removeChild(c) {
      n.children = n.children.filter(x => x !== c)
      c.parentNode = null
      return c
    },
    remove() {
      if (n.parentNode) n.parentNode.removeChild(n)
    },
    getBoundingClientRect: () => ({ left: 500, right: 560, top: 100, bottom: 116 }),
    offsetHeight: 0
  }
  return n
}

function fakePage() {
  const root = node('html')
  root.root = true
  const head = node('head')
  const body = node('body')
  root.appendChild(head)
  root.appendChild(body)
  const listeners = {}
  const find = (n, id) => (n.id === id ? n : n.children.reduce((hit, c) => hit || find(c, id), null))
  const doc = {
    head,
    body,
    createElement: node,
    getElementById: id => find(root, id),
    addEventListener(type, fn) {
      ;(listeners[type] = listeners[type] || []).push(fn)
    },
    removeEventListener(type, fn) {
      listeners[type] = (listeners[type] || []).filter(f => f !== fn)
    }
  }
  const intervals = []
  const win = {
    innerWidth: 1280,
    innerHeight: 720,
    setInterval(fn) {
      intervals.push(fn)
      return intervals.length
    },
    clearInterval: () => intervals.splice(0)
  }
  const fire = (type, target, relatedTarget = null) => (listeners[type] || []).forEach(fn => fn({ target, relatedTarget }))
  return { doc, win, body, fire, intervals, listeners }
}

const texts = n => (n.children.length ? n.children.flatMap(texts) : n.textContent ? [n.textContent] : [])

test('renderCard: header, a bar per item with the average mark, then the footer', () => {
  setLanguage('zh-Hans')
  const { doc } = fakePage()
  const card = node('div')
  renderCard(doc, card, cardView(ready(), typeOf))
  const [head, grid, foot] = card.children
  assert.deepEqual(texts(head), ['评分', '52', '近 50 场匹配 · 50 为平均'])
  assert.equal(grid.children.length, 24)
  const [name, bar, value] = grid.children
  assert.deepEqual([name.textContent, value.textContent], ['输出', '69'])
  assert.deepEqual([bar.children[0].style.width, bar.children[0].style.background], ['69%', '#0ac8b9'])
  assert.equal(bar.children[1].className, 'lbc-avg')
  // The right half of the grid starts each second item.
  assert.equal(grid.children[3].className, 'lbc-name lbc-right')
  assert.deepEqual(texts(foot), ['场均 KDA', '16.3 / 13.3 / 21.5', '前排 64%', '远程 36%'])
  const split = foot.children[2]
  assert.deepEqual(split.children.map(c => c.style.width), ['64%', '36%'])
  // A second render replaces the first.
  renderCard(doc, card, cardView(ready({ items: {} }), () => undefined))
  assert.deepEqual(card.children.length, 2)
  setLanguage('en')
})

test('renderCard: a champion card is narrower, with its name and toned rows', () => {
  const { doc } = fakePage()
  const card = node('div')
  const view = {
    kind: 'champion',
    title: 'Jayce',
    sub: 'Last 50 games',
    rows: [
      { label: 'Games', value: '4', tone: null },
      { label: 'Win rate', value: '25%', tone: 'low' }
    ]
  }
  renderCard(doc, card, view)
  const [head, rows] = card.children
  assert.deepEqual(texts(head), ['Jayce', 'Last 50 games'])
  assert.equal(head.children[0].className, 'lbc-title')
  assert.deepEqual(texts(rows), ['Games', '4', 'Win rate', '25%'])
  assert.equal(rows.children[1].children[1].style.color, '#e84057')
  assert.equal(card.style.width, cardWidth(view) + 'px')
  assert.ok(cardWidth(view) < cardWidth(cardView(ready(), typeOf)))
  // The rating card after it gets its own width back.
  renderCard(doc, card, cardView(ready(), typeOf))
  assert.equal(card.style.width, '264px')
})

test('glue: hovering a marked element shows its card in place; leaving or pressing hides it', () => {
  setLanguage('en')
  const { doc, win, body, fire } = fakePage()
  const badge = node('div')
  const inner = node('span')
  badge.appendChild(inner)
  body.appendChild(badge)
  const other = node('div')
  body.appendChild(other)
  startRatingCard({ doc, win })
  // Nothing is added before a card is shown.
  assert.equal(doc.getElementById(CARD_ID), null)
  setCard(badge, cardView(ready(), typeOf))
  fire('mouseover', inner)
  const card = doc.getElementById(CARD_ID)
  assert.ok(doc.getElementById(CARD_STYLE_ID))
  assert.deepEqual([card.style.display, card.style.left, card.style.top], ['block', '398px', '122px'])
  assert.equal(texts(card)[1], '52')
  // Moving inside the badge keeps it; leaving to another element hides it.
  fire('mouseout', inner, badge)
  assert.equal(card.style.display, 'block')
  fire('mouseout', badge, other)
  assert.equal(card.style.display, 'none')
  fire('mouseover', inner)
  assert.equal(card.style.display, 'block')
  fire('mousedown', inner)
  assert.equal(card.style.display, 'none')
  // Unmarked elements show nothing.
  fire('mouseover', other)
  assert.equal(card.style.display, 'none')
  assert.equal(cardOf(other), null)
})

test('glue: a card whose element was replaced is hidden on the next poll; stop removes the listeners', () => {
  const { doc, win, body, fire, intervals, listeners } = fakePage()
  const badge = node('div')
  body.appendChild(badge)
  setCard(badge, cardView(ready(), typeOf))
  const view = startRatingCard({ doc, win })
  fire('mouseover', badge)
  const card = doc.getElementById(CARD_ID)
  assert.equal(card.style.display, 'block')
  intervals.forEach(fn => fn())
  assert.equal(card.style.display, 'block')
  badge.remove()
  intervals.forEach(fn => fn())
  assert.equal(card.style.display, 'none')
  view.stop()
  assert.deepEqual([listeners.mouseover.length, listeners.mouseout.length, listeners.mousedown.length], [0, 0, 0])
  // A removed card is cleared from its element too.
  setCard(badge, null)
  assert.equal(cardOf(badge), null)
})

test('renderCard: the record with you closes the footer, toned', () => {
  setLanguage('zh-Hans')
  const { doc } = fakePage()
  const card = node('div')
  const view = { ...cardView(ready(), typeOf), together: { label: '和你同队（匹配局）', text: '7胜5负 · 58%', tone: 'up' } }
  renderCard(doc, card, view)
  const foot = card.children[2]
  const row = foot.children.at(-1)
  assert.deepEqual(texts(row), ['和你同队（匹配局）', '7胜5负 · 58%'])
  assert.equal(row.children[1].style.color, '#0ac8b9')
  // Only the record: the footer still shows.
  renderCard(doc, card, { ...cardView(ready({ items: { damage: 60 }, kda: null }), () => undefined), kda: null, style: null, together: { label: 'x', text: '1胜0负 · 100%', tone: 'up' } })
  assert.deepEqual(texts(card.children.at(-1)), ['x', '1胜0负 · 100%'])
  setLanguage('en')
})
