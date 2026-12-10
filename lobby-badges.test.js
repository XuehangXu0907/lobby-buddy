import test from 'node:test'
import assert from 'node:assert/strict'
import { badgeView, togetherView, startLobbyBadges, BADGE_CLASS, PICKS_CLASS, PICKS_WIDTH, PICKS_EDGE, picksTransform, SCORE_OFFSET, PICKS_OFFSET } from './lobby-badges.js'
import { cardOf } from './rating-card.js'
import { readBadgeMembers, togetherRecord, localPuuidOf } from './index.js'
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

test('badgeView: rating text, tone boundaries and hover card', () => {
  setLanguage('en')
  for (const [value, tone] of [[49, 'low'], [50, 'mid'], [64, 'mid'], [65, 'high'], [64.4, 'mid']]) {
    assert.equal(badgeView(ready(value)).tone, tone, String(value))
  }
  const v = badgeView(ready(52.6))
  assert.equal(v.text, '53')
  assert.equal(v.label, 'RATING')
  assert.deepEqual(v.parts, [])
  assert.equal(v.note, '')
  assert.deepEqual(v.card.items.map(i => [i.label, i.value, i.tone]), [['Damage', 60, 'high'], ['KP', 55, 'mid']])
  assert.equal(v.card.sub, 'Last 20 matchmade games · 50 = average')
})

test('badgeView: few games adds a dim note; Simplified Chinese', () => {
  setLanguage('en')
  assert.equal(badgeView(ready(50, { mark: 'few' })).note, 'Few games')
  setLanguage('zh-Hans')
  const v = badgeView(ready(66, { mark: 'few' }))
  assert.deepEqual([v.text, v.tone, v.note, v.label], ['66', 'high', '场次太少', '评分'])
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
  // The client's banner element inside its own holder; our elements go in the holder.
  const banner = (attrs) => {
    const host = node('div', ['lobby-banner'])
    const b = node('lol-regalia-parties-v2-element')
    Object.assign(b.attrs, attrs)
    const c = node('div', ['player-identity-container'])
    b.appendChild(c)
    host.appendChild(b)
    body.appendChild(host)
    return { b, c, host }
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
  assert.equal(badgesOf(one.host).length, 1)
  assert.deepEqual(textsOf(badgesOf(one.host)[0]), ['RATING', '70'])
  assert.equal(badgesOf(one.host)[0].children[1].classes[0], 'rs-tone-high')
  assert.deepEqual(textsOf(badgesOf(two.host)[0]), ['RATING', '40'])
  assert.equal(badgesOf(three.host).length, 0)
  assert.equal(one.host.style.position, 'relative')
  assert.equal(badgesOf(one.host)[0].parentNode, one.host)
  assert.equal(badgesOf(one.host)[0].getAttribute('title'), null)
  assert.equal(cardOf(badgesOf(one.host)[0]).rating, 70)
  assert.equal(cardOf(badgesOf(two.host)[0]).tone, 'low')
})

test('glue: unchanged view is not rewritten, a changed one is', () => {
  const { doc, banner, win } = fakeClient()
  const one = banner({ puuid: 'a' })
  let info = { state: 'loading' }
  const view = startLobbyBadges({ doc, win, getMembers: () => [{ puuid: 'a' }], getInfo: () => info })
  const first = badgesOf(one.host)[0]
  assert.equal(first.children[0].textContent, '…')
  view.tick()
  assert.equal(badgesOf(one.host)[0], first)
  info = ready(55)
  view.tick()
  assert.equal(badgesOf(one.host).length, 1)
  assert.deepEqual(textsOf(badgesOf(one.host)[0]), ['RATING', '55'])
})

test('glue: badge is removed when the member leaves or the lobby is not eligible', () => {
  const { doc, banner, win } = fakeClient()
  const one = banner({ puuid: 'a' })
  let members = [{ puuid: 'a' }]
  const view = startLobbyBadges({ doc, win, getMembers: () => members, getInfo: () => ready(50) })
  assert.equal(badgesOf(one.host).length, 1)
  members = [{ puuid: 'other' }]
  view.tick()
  assert.equal(badgesOf(one.host).length, 0)
  members = [{ puuid: 'a' }]
  view.tick()
  assert.equal(badgesOf(one.host).length, 1)
  members = null
  view.tick()
  assert.equal(badgesOf(one.host).length, 0)
})

test('glue: nothing is added when there are no members (custom or other mode)', () => {
  const { doc, banner, win } = fakeClient()
  const one = banner({ puuid: 'a' })
  startLobbyBadges({ doc, win, getMembers: () => null, getInfo: () => ready(50) })
  assert.equal(badgesOf(one.host).length, 0)
  assert.equal(one.host.style.position, undefined)
})

test('glue: champion icons, most played and best win rate, with captions and cards', () => {
  setLanguage('zh-Hans')
  const { doc, banner, win } = fakeClient()
  const one = banner({ puuid: 'a' })
  let info = ready(55, { championStats: { 7: { games: 4, wins: 3, last: 1 }, 8: { games: 2, wins: 0, last: 0 } } })
  let members = [{ puuid: 'a' }]
  const view = startLobbyBadges({
    doc,
    win,
    getMembers: () => members,
    getInfo: () => info,
    getName: id => ({ 7: '乐芙兰' })[id]
  })
  const picksOf = () => one.host.querySelectorAll('.' + PICKS_CLASS)
  assert.equal(picksOf().length, 1)
  const [most, best] = picksOf()[0].children
  assert.deepEqual(most.children[0].textContent, '常用')
  const icons = row => row.querySelectorAll('div.rs-pick')
  assert.deepEqual(icons(most).map(p => p.children[1].textContent), ['4场', '2场'])
  assert.equal(icons(most)[0].children[0].getAttribute('src'), '/lol-game-data/assets/v1/champion-icons/7.png')
  assert.deepEqual(icons(best).map(p => [p.children[1].textContent, p.children[1].classes.join(' ')]), [
    ['75%', 'rs-pick-cap rs-tone-high']
  ])
  assert.equal(cardOf(icons(most)[0]).title, '乐芙兰')
  // Unchanged: the same box stays; changed: rebuilt; member gone: removed.
  const first = picksOf()[0]
  view.tick()
  assert.equal(picksOf()[0], first)
  info = ready(55, { championStats: { 7: { games: 5, wins: 3, last: 0 } } })
  view.tick()
  assert.notEqual(picksOf()[0], first)
  assert.equal(picksOf().length, 1)
  members = [{ puuid: 'other' }]
  view.tick()
  assert.equal(picksOf().length, 0)
  // No repeated champion: no icons, the badge stays.
  members = [{ puuid: 'a' }]
  info = ready(55, { championStats: { 7: { games: 1, wins: 1, last: 0 } } })
  view.tick()
  assert.equal(picksOf().length, 0)
  assert.equal(badgesOf(one.host).length, 1)
  setLanguage('en')
})

test('glue: score and icons sit in the banner holder above the identity block, centred on it', () => {
  const { doc, banner, win } = fakeClient()
  const one = banner({ puuid: 'a' })
  one.c.getBoundingClientRect = () => ({ left: 100, top: 200, width: 80, height: 50 })
  one.host.getBoundingClientRect = () => ({ left: 50, top: 60, width: 190, height: 500 })
  one.b.getBoundingClientRect = () => ({ left: 52, top: 60, width: 150, height: 500 })
  // A holder the client already positions keeps its own position.
  const positioned = banner({ puuid: 'b' })
  win.getComputedStyle = el => ({ position: el === positioned.host ? 'absolute' : 'static' })
  const info = ready(55, { championStats: { 7: { games: 4, wins: 3, last: 0 } } })
  startLobbyBadges({ doc, win, getMembers: () => [{ puuid: 'a' }, { puuid: 'b' }], getInfo: () => info })
  const badge = badgesOf(one.host)[0]
  const box = one.host.querySelectorAll('.' + PICKS_CLASS)[0]
  assert.deepEqual([badge.style.left, badge.style.top], ['90px', 200 - 60 + SCORE_OFFSET + 'px'])
  assert.deepEqual([box.style.left, box.style.top], ['90px', 200 - 60 + PICKS_OFFSET + 'px'])
  assert.equal(box.style.transform, picksTransform(150))
  assert.ok(box.style.transform.includes('scale('))
  assert.ok(PICKS_OFFSET > SCORE_OFFSET && PICKS_OFFSET < 0)
  assert.equal(one.host.style.position, 'relative')
  assert.equal(positioned.host.style.position, undefined)
  // Nothing inside the client's banner element itself.
  assert.equal(one.b.querySelectorAll('.' + BADGE_CLASS).length, 0)
})

test('icon CSS: groups at the two sides, the middle lets the pointer through to the client button', () => {
  const { doc, banner, win } = fakeClient()
  banner({ puuid: 'a' })
  startLobbyBadges({ doc, win, getMembers: () => [{ puuid: 'a' }], getInfo: () => ready(50) })
  const css = doc.head.children.map(n => n.textContent).join('')
  const picks = css.slice(css.indexOf('.rs-lobby-picks{'))
  for (const piece of [
    'justify-content:space-between;pointer-events:none',
    '.rs-pick-most{margin-right:auto}',
    '.rs-pick-best{margin-left:auto}',
    'width:20px;pointer-events:auto',
    'transform-origin:50% 0'
  ]) {
    assert.ok(picks.includes(piece), piece)
  }
  // Two groups of three 20 px icons with 1 px between leave at least 28 px free in the middle.
  assert.ok(PICKS_WIDTH - 2 * (3 * 20 + 2 * 1) >= 28)
})

test('picksTransform: centred, scaled down only on a banner too narrow for the icons', () => {
  // The two banner widths measured in the client: own 193 px, a teammate's 173 px.
  assert.equal(picksTransform(193), 'translateX(-50%)')
  assert.equal(picksTransform(173), 'translateX(-50%)')
  assert.equal(picksTransform(PICKS_WIDTH + 2 * PICKS_EDGE), 'translateX(-50%)')
  assert.equal(picksTransform(140), `translateX(-50%) scale(${((140 - 2 * PICKS_EDGE) / PICKS_WIDTH).toFixed(3)})`)
  assert.equal(picksTransform(0), 'translateX(-50%)')
})

const rich = (kda, champions, extra = {}) => ({
  state: 'ready',
  rating: { rating: 52.6, count: 20, mark: null, items: { damage: 60 }, kda, champions, ...extra }
})
const KDA = { kills: 20, deaths: 10, assists: 14, games: 4 }

test('badgeView: KDA and play style parts, only the known ones, and the card footer', () => {
  setLanguage('en')
  const type = { 1: 'melee', 2: 'ranged' }
  const full = badgeView(rich(KDA, { 1: 3, 2: 1 }), { typeOf: id => type[id] })
  assert.deepEqual(full.parts, [{ label: 'KDA', value: '3.4' }, { label: '', value: 'Frontline' }])
  assert.deepEqual(full.card.kda, { label: 'Avg KDA', text: '5.0 / 2.5 / 3.5' })
  assert.deepEqual(full.card.style, { front: 75, frontText: 'Frontline 75%', rangedText: 'Ranged 25%' })
  const noType = badgeView(rich(KDA, { 1: 3, 2: 1 }))
  assert.deepEqual(noType.parts, [{ label: 'KDA', value: '3.4' }])
  const none = badgeView(rich({ kills: 0, deaths: 0, assists: 0, games: 0 }, {}))
  assert.deepEqual(none.parts, [])
  // The row score (bare) carries neither label nor parts, but the same card.
  const bare = badgeView(rich(KDA, { 1: 3 }), { bare: true, typeOf: () => 'melee' })
  assert.deepEqual([bare.label, bare.parts], ['', []])
  assert.deepEqual([bare.card.kda.text, bare.card.style.front], ['5.0 / 2.5 / 3.5', 100])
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
  const badge = () => badgesOf(one.host)[0]
  assert.deepEqual(textsOf(badge()), ['RATING', '53', '·', 'KDA 3.4'])
  types = { 1: 'melee', 2: 'ranged' }
  view.tick()
  assert.deepEqual(textsOf(badge()), ['RATING', '53', '·', 'KDA 3.4', '·', 'Frontline'])
  assert.equal(badgesOf(one.host).length, 1)
  const kdaPart = badge().children[3]
  assert.deepEqual(kdaPart.children.map(c => [c.textContent, c.classes[0] || '']), [['KDA ', ''], ['3.4', 'rs-val']])
  assert.equal(badge().children[2].classes[0], 'rs-sep')
  assert.equal(cardOf(badge()).style.rangedText, 'Ranged 25%')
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
    assert.deepEqual(textsOf(badgesOf(one.host)[0]), want)
  }
  assert.equal(badgesOf(one.host)[0].children[2].classes.includes('rs-dim'), true)
})

test('badge CSS: one quiet line of small text, no plate or lines, centred at the top, in the client fonts', () => {
  const { doc, banner, win } = fakeClient()
  banner({ puuid: 'a' })
  startLobbyBadges({ doc, win, getMembers: () => [{ puuid: 'a' }], getInfo: () => ready(50) })
  // The badge's own rules, before the champion icons' ones.
  const css = doc.head.children.map(n => n.textContent).join('').split('.rs-lobby-picks{')[0]
  for (const piece of [
    'top:0;left:50%;transform:translateX(-50%);z-index:1',
    'align-items:baseline;gap:0;padding:0;white-space:nowrap;background:none',
    'text-shadow:0 1px 2px rgba(0,0,0,.95)',
    'pointer-events:auto',
    'var(--font-display, "LoL Display", serif)',
    'var(--font-body, "LoL Body", sans-serif)',
    'font-size:12px;font-weight:700',
    'font-size:9px;font-weight:600;color:#a09b8c;text-transform:uppercase',
    '.rs-sep{margin:0 4px;font-size:10px;font-weight:600;color:#5b5a56}',
    '.rs-val{color:#cdbe91}'
  ]) {
    assert.ok(css.includes(piece), piece)
  }
  assert.ok(!css.includes('border:1px solid'))
  assert.ok(!css.includes('::before') && !css.includes('radial-gradient'))
})

test('togetherView: record line, card text with the win rate, tone by more wins or losses', () => {
  setLanguage('zh-Hans')
  assert.deepEqual(togetherView({ games: 12, wins: 7 }), { line: '同队 7胜5负', card: '7胜5负 · 58%', tone: 'up' })
  assert.equal(togetherView({ games: 4, wins: 1 }).tone, 'down')
  assert.equal(togetherView({ games: 2, wins: 1 }).tone, null)
  assert.equal(togetherView({ games: 0, wins: 0 }), null)
  assert.equal(togetherView(null), null)
  setLanguage('en')
  assert.equal(togetherView({ games: 3, wins: 3 }).line, 'With you 3W 0L')
})

test('badgeView: the record with you is the last part and a card row; none without games', () => {
  setLanguage('en')
  const view = badgeView(ready(55), { together: { games: 5, wins: 2 } })
  assert.deepEqual(view.parts.at(-1), { label: '', value: 'With you 2W 3L', tone: 'down' })
  assert.deepEqual(view.card.together, { label: 'With you (matchmade)', text: '2W 3L · 40%', tone: 'down' })
  assert.equal(badgeView(ready(55), { together: null }).parts.length, 0)
  assert.equal(badgeView(ready(55), { together: null }).card.together, undefined)
  // The row score in custom lobbies stays bare.
  assert.deepEqual(badgeView(ready(55), { bare: true, together: { games: 5, wins: 2 } }).parts, [])
})

test('togetherRecord: from my games, else from theirs; nothing for me or without games', () => {
  const entry = mates => ({ state: 'ready', rating: { mates } })
  const mine = entry({ f: { games: 6, wins: 4 } })
  const theirs = entry({ me: { games: 9, wins: 1 } })
  assert.deepEqual(togetherRecord(mine, theirs, 'me', 'f'), { games: 6, wins: 4 })
  assert.equal(togetherRecord(entry({}), theirs, 'me', 'f'), null)
  assert.deepEqual(togetherRecord({ state: 'loading' }, theirs, 'me', 'f'), { games: 9, wins: 1 })
  assert.deepEqual(togetherRecord(undefined, theirs, 'me', 'f'), { games: 9, wins: 1 })
  assert.equal(togetherRecord(mine, theirs, 'me', 'me'), null)
  assert.equal(togetherRecord(mine, theirs, null, 'f'), null)
  assert.equal(togetherRecord(entry({ f: { games: 0, wins: 0 } }), undefined, 'me', 'f'), null)
})

test('glue: the record with you closes the line, its value toned', () => {
  setLanguage('zh-Hans')
  const { doc, banner, win } = fakeClient()
  const one = banner({ puuid: 'a' })
  const two = banner({ puuid: 'me' })
  const records = { a: { games: 12, wins: 7 } }
  startLobbyBadges({
    doc,
    win,
    getMembers: () => [{ puuid: 'a' }, { puuid: 'me' }],
    getInfo: () => ready(53),
    getTogether: puuid => records[puuid] || null
  })
  const badge = badgesOf(one.host)[0]
  assert.deepEqual(textsOf(badge), ['评分', '53', '·', '同队 7胜5负'])
  const part = badge.children[3]
  assert.deepEqual(part.children.map(c => [c.textContent, c.classes.join(' ')]), [['同队 7胜5负', 'rs-val rs-up']])
  assert.equal(cardOf(badge).together.text, '7胜5负 · 58%')
  assert.deepEqual(textsOf(badgesOf(two.host)[0]), ['评分', '53'])
  setLanguage('en')
})

test('glue: a banner covered by another screen (a profile opened from the lobby) loses its score and icons', () => {
  setLanguage('en')
  const { doc, body, banner, win } = fakeClient()
  const one = banner({ puuid: 'a' })
  one.c.getBoundingClientRect = () => ({ left: 100, top: 200, width: 80, height: 50 })
  one.host.getBoundingClientRect = () => ({ left: 50, top: 60, width: 190, height: 500 })
  one.b.getBoundingClientRect = () => ({ left: 52, top: 60, width: 150, height: 500 })
  const profile = node('div', ['profile-screen'])
  body.appendChild(profile)
  // What the page has on top at the centre of the identity block.
  let top = one.c
  const points = []
  doc.elementFromPoint = (x, y) => {
    points.push([x, y])
    return top
  }
  const info = ready(55, { championStats: { 7: { games: 4, wins: 3, last: 0 } } })
  const view = startLobbyBadges({ doc, win, getMembers: () => [{ puuid: 'a' }], getInfo: () => info })
  const shown = () => [badgesOf(one.host).length, one.host.querySelectorAll('.' + PICKS_CLASS).length]
  assert.deepEqual(shown(), [1, 1])
  assert.deepEqual(points.at(-1), [140, 225])
  top = profile
  view.tick()
  assert.deepEqual(shown(), [0, 0])
  top = one.c
  view.tick()
  assert.deepEqual(shown(), [1, 1])
  // Our own elements over the banner do not count as covering it.
  top = badgesOf(one.host)[0]
  view.tick()
  assert.deepEqual(shown(), [1, 1])
  const card = node('div')
  card.id = 'lobby-buddy-rating-card'
  const inner = node('span')
  card.appendChild(inner)
  body.appendChild(card)
  top = inner
  view.tick()
  assert.deepEqual(shown(), [1, 1])
  // Nothing hit (the point is off the window) or a block not laid out: not shown.
  top = null
  view.tick()
  assert.deepEqual(shown(), [0, 0])
  top = one.c
  one.c.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0 })
  view.tick()
  assert.deepEqual(shown(), [0, 0])
})

test('localPuuidOf: the local player from the lobby data, null without one', () => {
  assert.equal(localPuuidOf({ localMember: { puuid: 'me' }, members: [{ puuid: 'f' }] }), 'me')
  assert.equal(localPuuidOf({ localMember: {} }), null)
  assert.equal(localPuuidOf({ members: [] }), null)
  assert.equal(localPuuidOf(null), null)
})
