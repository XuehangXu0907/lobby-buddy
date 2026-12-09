import test from 'node:test'
import assert from 'node:assert/strict'
import {
  championOfUrl,
  rateTone,
  rateView,
  startChampSelectRates,
  RATE_CLASS,
  LINE_CLASS,
  RATES_STYLE_ID,
  RATES_URL,
  RATES_KEY,
  RATES_RETRY_MS,
  createRatesFeed
} from './champ-select-rates.js'
import { cardOf } from './rating-card.js'
import { setLanguage } from './i18n.js'

const DATA = {
  source: 'Hexdata',
  patch: '16.23',
  champions: { 157: { win: 58.6, pick: 12.1 }, 518: { win: 45.9, pick: 2.4 }, 74: { win: 50.2, pick: 5 } }
}

test('championOfUrl: ids from icon, tile and splash paths, aliases from game asset paths', () => {
  assert.deepEqual(championOfUrl('url("/lol-game-data/assets/v1/champion-icons/950.png")'), { id: 950 })
  assert.deepEqual(championOfUrl('/lol-game-data/assets/v1/champion-splashes/157/157000.jpg'), { id: 157 })
  assert.deepEqual(championOfUrl('/lol-game-data/assets/v1/champion-tiles/74/74000.jpg'), { id: 74 })
  assert.deepEqual(
    championOfUrl('url("https://127.0.0.1:5673/lol-game-data/assets/ASSETS/Characters/KSante/Skins/Base/Images/ksante_splash.jpg")'),
    { alias: 'ksante' }
  )
  assert.equal(championOfUrl('none'), null)
  assert.equal(championOfUrl(''), null)
  assert.equal(championOfUrl(undefined), null)
})

test('rateTone: teal from 52, red under 48, gold between', () => {
  assert.equal(rateTone(52), 'high')
  assert.equal(rateTone(51.9), 'mid')
  assert.equal(rateTone(48), 'mid')
  assert.equal(rateTone(47.9), 'low')
})

test('rateView: both rates with one decimal, a champion hover card with the source', () => {
  setLanguage('zh-Hans')
  assert.deepEqual(rateView(DATA, 157, '亚索'), {
    win: '58.6%',
    pick: '12.1%',
    tone: 'high',
    card: {
      kind: 'champion',
      title: '亚索',
      sub: '版本 16.23',
      rows: [
        { label: '胜率', value: '58.6%', tone: 'high' },
        { label: '选取率', value: '12.1%', tone: null },
        { label: '数据来源', value: 'hexdata.com.cn', tone: null }
      ]
    }
  })
  assert.equal(rateView(DATA, 74).pick, '5.0%')
  assert.equal(rateView({ ...DATA, date: '2026-12-07' }, 157).card.sub, '版本 16.23 · 12-07')
  assert.equal(rateView({ ...DATA, patch: '', date: '2026-12-07' }, 157).card.sub, '12-07')
  assert.equal(rateView(DATA, 74).card.title, '')
  assert.equal(rateView(DATA, 1), null)
  assert.equal(rateView(null, 157), null)
  assert.equal(rateView({ champions: { 1: { win: 'x', pick: 1 } } }, 1), null)
  setLanguage('en')
})

// --- glue against a tiny fake DOM

function node(tag, classes = []) {
  const n = {
    tag,
    tagName: tag.toUpperCase(),
    classes: [...classes],
    attrs: {},
    style: {},
    children: [],
    parentNode: null,
    _text: '',
    id: '',
    get className() {
      return n.classes.join(' ')
    },
    set className(v) {
      n.classes = String(v).split(' ').filter(Boolean)
    },
    get classList() {
      return { contains: k => n.classes.includes(k) }
    },
    get textContent() {
      return n._text + n.children.map(c => c.textContent).join('')
    },
    set textContent(v) {
      n._text = String(v)
      n.children = []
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
      const cls = sel.split('.').filter(Boolean)
      const out = []
      const walk = x => {
        for (const c of x.children) {
          if (cls.every(k => c.classes.includes(k))) out.push(c)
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

// The client's Mayhem champion select: three cards to pick from (a picture
// layer inside the card's wrappers), the bench and a team row's icon. Each
// picture's background image is held in bg, which getComputedStyle reads.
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
    getElementById: id => root.querySelectorAll('').find(n => n.id === id) || null,
    querySelectorAll: sel => root.querySelectorAll(sel),
    querySelector: sel => root.querySelector(sel)
  }
  const bg = new Map()
  const positions = new Map()
  const win = {
    setInterval: () => 1,
    clearInterval: () => {},
    getComputedStyle: el => ({ backgroundImage: bg.get(el) || 'none', position: el.style.position || positions.get(el) || 'static' })
  }
  const card = alias => {
    const outer = node('div', ['champion-card-component-outer'])
    const wrapper = node('div', ['champion-card-component-wrapper'])
    const layers = node('div', ['champion-card-component-champion-layer-wrapper'])
    const layer = node('div', ['champion-card-component-champion-layer', 'champion-card-component-champion-layer-1'])
    bg.set(layer, `url("https://127.0.0.1:5673/lol-game-data/assets/ASSETS/Characters/${alias}/Skins/Base/Images/x.jpg")`)
    layers.appendChild(layer)
    wrapper.appendChild(layers)
    outer.appendChild(wrapper)
    body.appendChild(outer)
    return { outer, layer }
  }
  const bench = id => {
    const item = node('div', ['champion-bench-item', 'ember-view'])
    const icon = node('div', ['bench-champion-icon'])
    const picture = node('div', ['bench-champion-background'])
    bg.set(picture, `url("/lol-game-data/assets/v1/champion-icons/${id}.png")`)
    icon.appendChild(picture)
    item.appendChild(icon)
    body.appendChild(item)
    return { item, picture }
  }
  const rowIcon = id => {
    const container = node('div', ['champion-icon-container'])
    const picture = node('div', ['portrait-icon', 'fit-icon'])
    if (id) bg.set(picture, `url("/lol-game-data/assets/v1/champion-icons/${id}.png")`)
    container.appendChild(picture)
    body.appendChild(container)
    positions.set(container, 'absolute')
    return { container, picture }
  }
  return { doc, win, bg, card, bench, rowIcon }
}

const ownOf = (host, cls) => host.children.filter(c => c.classes.includes(cls))

test('glue: a line under each pick card, a tag on bench and row portraits, with hover cards', () => {
  setLanguage('zh-Hans')
  const { doc, win, card, bench, rowIcon } = fakeChampSelect()
  const yasuo = card('Yasuo')
  const unknown = card('Nobody')
  const neeko = bench(518)
  const row = rowIcon(74)
  const empty = rowIcon(null)
  const rates = startChampSelectRates({
    doc,
    win,
    getData: () => DATA,
    isOn: () => true,
    getName: id => ({ 157: '亚索', 518: '妮蔻' })[id],
    idOfAlias: alias => ({ yasuo: 157 })[alias]
  })
  // The line hangs from the card's outermost element.
  const [line] = ownOf(yasuo.outer, LINE_CLASS)
  assert.ok(line)
  assert.equal(line.textContent, '胜率58.6%·选取率12.1%')
  assert.deepEqual(line.children[1].classes, ['rs-rate-v', 'rs-tone-high'])
  assert.equal(cardOf(line).title, '亚索')
  assert.equal(yasuo.outer.style.position, 'relative')
  assert.equal(ownOf(unknown.outer, LINE_CLASS).length, 0)
  // Portrait tags: the win rate only, toned; the client's own position kept.
  const [tag] = ownOf(neeko.item, RATE_CLASS)
  assert.equal(tag.textContent, '45.9%')
  assert.deepEqual(tag.classes, [RATE_CLASS, 'rs-tone-low'])
  assert.equal(cardOf(tag).rows[1].value, '2.4%')
  const [rowTag] = ownOf(row.container, RATE_CLASS)
  assert.equal(rowTag.textContent, '50.2%')
  assert.equal(row.container.style.position, undefined)
  assert.equal(ownOf(empty.container, RATE_CLASS).length, 0)
  assert.equal(doc.head.children.filter(s => s.id === RATES_STYLE_ID).length, 1)
  rates.stop()
  assert.equal(doc.querySelectorAll('.' + RATE_CLASS).length + doc.querySelectorAll('.' + LINE_CLASS).length, 0)
  setLanguage('en')
})

test('glue: elements stay while unchanged, follow a new champion, and leave outside Mayhem or without data', () => {
  setLanguage('en')
  const { doc, win, bg, bench } = fakeChampSelect()
  const slot = bench(157)
  let on = true
  let data = DATA
  const rates = startChampSelectRates({ doc, win, getData: () => data, isOn: () => on, getName: () => undefined })
  const first = ownOf(slot.item, RATE_CLASS)[0]
  rates.tick()
  assert.equal(ownOf(slot.item, RATE_CLASS)[0], first)
  assert.equal(ownOf(slot.item, RATE_CLASS).length, 1)
  // A swap puts another champion on the bench slot: same element, new text.
  bg.set(slot.picture, 'url("/lol-game-data/assets/v1/champion-icons/74.png")')
  rates.tick()
  assert.equal(ownOf(slot.item, RATE_CLASS)[0], first)
  assert.equal(first.textContent, '50.2%')
  assert.deepEqual(first.classes, [RATE_CLASS, 'rs-tone-mid'])
  // A champion missing from the data loses its tag.
  bg.set(slot.picture, 'url("/lol-game-data/assets/v1/champion-icons/1.png")')
  rates.tick()
  assert.equal(ownOf(slot.item, RATE_CLASS).length, 0)
  bg.set(slot.picture, 'url("/lol-game-data/assets/v1/champion-icons/157.png")')
  rates.tick()
  assert.equal(ownOf(slot.item, RATE_CLASS).length, 1)
  on = false
  rates.tick()
  assert.equal(ownOf(slot.item, RATE_CLASS).length, 0)
  on = true
  data = null
  rates.tick()
  assert.equal(ownOf(slot.item, RATE_CLASS).length, 0)
  rates.stop()
})

// --- the daily feed

const table = (win = 50) => ({
  source: 'Hexdata',
  patch: '16.23',
  date: '2026-12-07',
  champions: Object.fromEntries(Array.from({ length: 120 }, (_, i) => [String(i + 1), { win, pick: 1 }]))
})

function memoryStore(initial = {}) {
  const values = { ...initial }
  return { get: k => values[k], set: (k, v) => (values[k] = JSON.parse(JSON.stringify(v))), values }
}

const two = n => String(n).padStart(2, '0')
const at = (day, hour = 12) => new Date(`2026-12-${two(day)}T${two(hour)}:00:00`).getTime()

test('createRatesFeed: one fetch per day, kept between client starts', async () => {
  const urls = []
  let served = table(51)
  const fetchFn = async url => {
    urls.push(url)
    return { ok: true, json: async () => served }
  }
  const store = memoryStore()
  let time = at(9)
  const feed = createRatesFeed({ fetchFn, store, now: () => time })
  assert.equal(feed.get(), null)
  const [a, b] = await Promise.all([feed.refresh(), feed.refresh()])
  assert.equal(a.champions['1'].win, 51)
  assert.equal(b, a)
  assert.deepEqual(urls, [RATES_URL])
  assert.equal(store.values[RATES_KEY].data.champions['1'].win, 51)
  // A client restart the same day reads the store, not the network.
  time = at(9, 23)
  const again = createRatesFeed({ fetchFn, store, now: () => time })
  assert.equal(again.get().champions['1'].win, 51)
  await again.refresh()
  assert.equal(urls.length, 1)
  // The next day fetches again.
  served = table(53)
  time = at(10, 8)
  assert.equal((await again.refresh()).champions['1'].win, 53)
  assert.equal(urls.length, 2)
})

test('createRatesFeed: a failure keeps the last good table and waits before trying again', async () => {
  let fail = true
  let calls = 0
  const fetchFn = async () => {
    calls += 1
    if (fail) throw new Error('offline')
    return { ok: true, json: async () => table(52) }
  }
  const store = memoryStore({ [RATES_KEY]: { day: '2026-12-08', data: table(49) } })
  let time = at(9)
  const feed = createRatesFeed({ fetchFn, store, now: () => time })
  assert.equal((await feed.refresh()).champions['1'].win, 49)
  assert.equal(calls, 1)
  time += RATES_RETRY_MS - 1
  await feed.refresh()
  assert.equal(calls, 1)
  fail = false
  time += 1
  assert.equal((await feed.refresh()).champions['1'].win, 52)
  assert.equal(calls, 2)
})

test('createRatesFeed: bad answers and bad stored values are ignored', async () => {
  const answers = [{ ok: false, status: 404 }, { ok: true, json: async () => ({ champions: { 1: { win: 50, pick: 1 } } }) }]
  const fetchFn = async () => answers.shift()
  const store = memoryStore({ [RATES_KEY]: { day: 7, data: table() } })
  let time = at(9)
  const feed = createRatesFeed({ fetchFn, store, now: () => time })
  assert.equal(feed.get(), null)
  assert.equal(await feed.refresh(), null)
  time += RATES_RETRY_MS
  assert.equal(await feed.refresh(), null)
  assert.equal(store.values[RATES_KEY].day, 7)
  const broken = createRatesFeed({ fetchFn: async () => ({ ok: true, json: async () => table() }), store: { get: () => { throw new Error('x') }, set: () => { throw new Error('y') } }, now: () => time })
  assert.equal((await broken.refresh()).champions['1'].win, 50)
})
