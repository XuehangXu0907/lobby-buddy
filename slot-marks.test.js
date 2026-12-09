import test from 'node:test'
import assert from 'node:assert/strict'
import { teamAverageOf } from './balance.js'
import { slotMarks, startSlotMarks, columnAverage, MARK_CLASS, SCORE_CLASS, WRONG_CLASS, AVG_CLASS, META_CLASS } from './slot-marks.js'
import { setLanguage } from './i18n.js'
import { cardOf } from './rating-card.js'

const names = { a: 'Ann#NA1', b: 'Bob#NA1', c: 'Cy#NA1', d: 'Dee#NA1', e: 'Eve#NA1' }
const nameOf = id => names[id]
const player = (puuid, team) => ({ puuid, team })
const roster = (players, spectators = []) => ({ players, spectators })

test('slotMarks: players already in place need no mark', () => {
  const r = roster([player('a', 'blue'), player('b', 'red')])
  assert.deepEqual(slotMarks({ team1: ['Ann'], team2: ['Bob'] }, r, nameOf), { team1: [], team2: [] })
})

test('slotMarks: players on the other side are marked in plan order', () => {
  const r = roster([player('a', 'red'), player('b', 'red'), player('c', 'blue')])
  assert.deepEqual(slotMarks({ team1: ['Bob', 'Ann', 'Cy'], team2: [] }, r, nameOf), {
    team1: ['Bob', 'Ann'],
    team2: []
  })
})

test('slotMarks: a spectator counts, and a name with #tag matches the full name', () => {
  const r = roster([player('a', 'blue')], [player('b', 'spectator')])
  assert.deepEqual(slotMarks({ team1: ['Ann'], team2: ['Bob#NA1'] }, r, nameOf), { team1: [], team2: ['Bob#NA1'] })
})

test('slotMarks: players who left the lobby are left out', () => {
  const r = roster([player('a', 'red')])
  assert.deepEqual(slotMarks({ team1: ['Ann', 'Zed'], team2: [] }, r, nameOf).team1, ['Ann'])
})

test('slotMarks: more planned than seats still lists everyone not in place', () => {
  const r = roster(['a', 'b', 'c', 'd', 'e'].map(id => player(id, 'red')))
  assert.equal(slotMarks({ team1: ['Ann', 'Bob', 'Cy', 'Dee', 'Eve'], team2: [] }, r, nameOf).team1.length, 5)
})

test('slotMarks: no plan or roster gives nothing', () => {
  assert.deepEqual(slotMarks(null, roster([]), nameOf), { team1: [], team2: [] })
  assert.deepEqual(slotMarks({ team1: ['Ann'], team2: [] }, null, nameOf), { team1: [], team2: [] })
})

// --- glue against a tiny fake DOM

function node(tag, classes = []) {
  const n = {
    tag,
    classes: [...classes],
    children: [],
    parentNode: null,
    isConnected: true,
    textContent: '',
    set className(v) {
      n.classes = String(v).split(' ')
    },
    id: '',
    attrs: {},
    style: {},
    writes: 0,
    get firstChild() {
      return n.children[0] || null
    },
    get nextSibling() {
      if (!n.parentNode) return null
      const list = n.parentNode.children
      return list[list.indexOf(n) + 1] || null
    },
    setAttribute(k, v) {
      n.attrs[k] = String(v)
      n.writes += 1
    },
    getAttribute: k => (k in n.attrs ? n.attrs[k] : null),
    removeChild(c) {
      c.remove()
    },
    insertBefore(c, ref) {
      if (c.parentNode) c.parentNode.children = c.parentNode.children.filter(x => x !== c)
      c.parentNode = n
      const at = ref ? n.children.indexOf(ref) : -1
      if (at < 0) n.children.push(c)
      else n.children.splice(at, 0, c)
      n.writes += 1
      return c
    },
    appendChild(c) {
      if (c.parentNode) c.parentNode.children = c.parentNode.children.filter(x => x !== c)
      c.parentNode = n
      n.children.push(c)
      n.writes += 1
      return c
    },
    remove() {
      if (n.parentNode) n.parentNode.children = n.parentNode.children.filter(x => x !== n)
      n.parentNode = null
      n.isConnected = false
      n.writes += 1
    },
    querySelectorAll(sel) {
      const [t, ...cls] = sel.split('.')
      const out = []
      const walk = x => {
        for (const c of x.children) {
          if ((!t || c.tag === t) && cls.every(k => c.classes.includes(k))) out.push(c)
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
  const lobby = node('div', ['custom-root', 'custom-lobby-show'])
  body.appendChild(lobby)
  const columns = []
  for (const cls of ['custom-game-team-one', 'custom-game-team-two']) {
    const col = node('div', ['custom-game-team', cls])
    const header = node('div', ['team-header'])
    header.textContent = cls.endsWith('one') ? 'TEAM 1' : 'TEAM 2'
    col.appendChild(header)
    const ul = node('ul', ['custom-game-team-members'])
    col.appendChild(ul)
    lobby.appendChild(col)
    const rows = []
    for (let i = 0; i < 5; i++) {
      const li = node('li', ['custom-game-team-member'])
      const info = node('div', ['custom-member-info-left'])
      li.appendChild(info)
      ul.appendChild(li)
      rows.push({ li, info })
    }
    columns.push(rows)
  }
  const fill = (rows, i, empty) => {
    const { info } = rows[i]
    for (const c of [...info.children]) if (c.classes.includes('custom-team-member-placeholder')) c.remove()
    if (empty) info.appendChild(node('div', ['custom-team-member-placeholder', 'member-info-left']))
  }
  const win = {
    interval: null,
    setInterval: fn => {
      win.interval = fn
      return 1
    },
    clearInterval: () => {}
  }
  return { doc, lobby, columns, fill, win }
}

const markTexts = rows => rows.map(r => r.info.querySelectorAll('.' + MARK_CLASS).map(m => m.textContent))

test('glue: empty rows get marks in order, occupied rows none', () => {
  const c = fakeClient()
  c.fill(c.columns[0], 1, true)
  c.fill(c.columns[0], 3, true)
  c.fill(c.columns[1], 0, true)
  startSlotMarks({ doc: c.doc, win: c.win, getMarks: () => ({ team1: ['Ann', 'Bob', 'Cy'], team2: ['Dee'] }) })
  assert.deepEqual(markTexts(c.columns[0]), [[], ['→ Ann'], [], ['→ Bob'], []])
  assert.deepEqual(markTexts(c.columns[1]), [['→ Dee'], [], [], [], []])
  assert.equal(c.doc.querySelectorAll('style').length, 1)
})

test('glue: a row that becomes occupied loses its mark; unchanged rows are not rewritten', () => {
  const c = fakeClient()
  c.fill(c.columns[0], 1, true)
  c.fill(c.columns[0], 2, true)
  const s = startSlotMarks({ doc: c.doc, win: c.win, getMarks: () => ({ team1: ['Ann', 'Bob'], team2: [] }) })
  const before = c.columns[0][2].info.writes
  s.tick()
  assert.equal(c.columns[0][2].info.writes, before)
  c.fill(c.columns[0], 1, false)
  s.tick()
  assert.deepEqual(markTexts(c.columns[0]), [[], [], ['→ Ann'], [], []])
})

test('glue: the text follows the plan and a stray extra mark is removed', () => {
  const c = fakeClient()
  c.fill(c.columns[1], 4, true)
  let marks = { team1: [], team2: ['Eve'] }
  const s = startSlotMarks({ doc: c.doc, win: c.win, getMarks: () => marks })
  const dup = c.doc.createElement('span')
  dup.classes = [MARK_CLASS]
  dup.textContent = 'x'
  c.columns[1][4].info.appendChild(dup)
  s.tick()
  assert.deepEqual(markTexts(c.columns[1])[4], ['→ Eve'])
  marks = { team1: [], team2: ['Cy'] }
  s.tick()
  assert.deepEqual(markTexts(c.columns[1])[4], ['→ Cy'])
})

test('glue: no marks without a plan or outside the custom lobby', () => {
  const c = fakeClient()
  c.fill(c.columns[0], 0, true)
  let marks = { team1: ['Ann'], team2: [] }
  const s = startSlotMarks({ doc: c.doc, win: c.win, getMarks: () => marks })
  assert.equal(c.doc.querySelectorAll('.' + MARK_CLASS).length, 1)
  marks = null
  s.tick()
  assert.equal(c.doc.querySelectorAll('.' + MARK_CLASS).length, 0)
  marks = { team1: ['Ann'], team2: [] }
  s.tick()
  assert.equal(c.doc.querySelectorAll('.' + MARK_CLASS).length, 1)
  c.lobby.classes = ['custom-root']
  s.tick()
  assert.equal(c.doc.querySelectorAll('.' + MARK_CLASS).length, 0)
})

test('glue: a throwing getMarks is caught', () => {
  const c = fakeClient()
  const warn = console.warn
  console.warn = () => {}
  try {
    startSlotMarks({
      doc: c.doc,
      win: c.win,
      getMarks: () => {
        throw new Error('boom')
      }
    })
  } finally {
    console.warn = warn
  }
})

// --- row scores

function seat(c, col, i, id, name = 'Ann') {
  const { li, info } = c.columns[col][i]
  li.id = String(id)
  for (const x of [...info.children]) x.remove()
  const nm = node('div', ['custom-member-name'])
  nm.textContent = name
  info.appendChild(nm)
  info.appendChild(node('div', ['custom-member-info-right']))
  return { li, info, nm }
}

const scoresOf = info => info.querySelectorAll('.' + SCORE_CLASS)
const ready = (rating, mark = 'ok') => ({ state: 'ready', rating: { rating, mark } })

function scoreGlue(c, players, infos) {
  return startSlotMarks({
    doc: c.doc,
    win: c.win,
    getMarks: () => null,
    getScores: () => ({ players, info: id => infos[id] })
  })
}

test('scores: matched by summonerId, so equal game names with different tags keep their own score', () => {
  const c = fakeClient()
  const a = seat(c, 0, 0, 111, 'Ahri Main')
  const b = seat(c, 1, 2, 222, 'Ahri Main')
  scoreGlue(
    c,
    [
      { puuid: 'p1', summonerId: 111 },
      { puuid: 'p2', summonerId: 222 }
    ],
    { p1: ready(53.2), p2: ready(71) }
  )
  assert.equal(scoresOf(a.info)[0].children[0].textContent, '53')
  assert.equal(scoresOf(b.info)[0].children[0].textContent, '71')
  assert.equal(scoresOf(a.info)[0].children[0].style.color, '#c8aa6e')
  assert.equal(scoresOf(b.info)[0].children[0].style.color, '#0ac8b9')
  assert.equal(a.nm.nextSibling, scoresOf(a.info)[0])
  assert.equal(scoresOf(a.info)[0].getAttribute('style').includes('pointer-events:auto'), true)
})

test('scores: a row id with no roster match gets none, and a stale one is removed', () => {
  const c = fakeClient()
  const a = seat(c, 0, 0, 999)
  const stale = c.doc.createElement('span')
  stale.classes = [SCORE_CLASS]
  a.info.appendChild(stale)
  scoreGlue(c, [{ puuid: 'p1', summonerId: 111 }], { p1: ready(50) })
  assert.equal(scoresOf(a.info).length, 0)
})

test('scores: exactly one per row, and no rewrite when unchanged', () => {
  const c = fakeClient()
  const a = seat(c, 0, 0, 111)
  const s = scoreGlue(c, [{ puuid: 'p1', summonerId: 111 }], { p1: ready(40) })
  const dup = c.doc.createElement('span')
  dup.classes = [SCORE_CLASS]
  a.info.appendChild(dup)
  s.tick()
  assert.equal(scoresOf(a.info).length, 1)
  const before = a.info.writes
  const el = scoresOf(a.info)[0]
  const elWrites = el.writes
  s.tick()
  assert.equal(a.info.writes, before)
  assert.equal(el.writes, elWrites)
  assert.equal(scoresOf(a.info)[0], el)
})

test('scores: removed when the row empties; the view follows the rating', () => {
  const c = fakeClient()
  const a = seat(c, 0, 0, 111)
  const infos = { p1: ready(40) }
  const s = scoreGlue(c, [{ puuid: 'p1', summonerId: 111 }], infos)
  assert.equal(scoresOf(a.info)[0].children[0].style.color, '#e84057')
  infos.p1 = ready(65)
  s.tick()
  assert.equal(scoresOf(a.info)[0].children[0].textContent, '65')
  assert.equal(scoresOf(a.info).length, 1)
  c.fill(c.columns[0], 0, true)
  s.tick()
  assert.equal(c.doc.querySelectorAll('.' + SCORE_CLASS).length, 0)
})

test('scores: every view state', () => {
  const c = fakeClient()
  const rows = [111, 222, 333, 444, 555].map((id, i) => seat(c, 0, i, id))
  const players = [111, 222, 333, 444, 555].map(id => ({ puuid: 'p' + id, summonerId: id }))
  scoreGlue(c, players, {
    p111: undefined,
    p222: { state: 'loading' },
    p333: { state: 'failed' },
    p444: ready(0, 'none'),
    p555: ready(52, 'few')
  })
  const text = i => scoresOf(rows[i].info)[0].children.map(x => x.textContent)
  assert.deepEqual(text(0), ['…'])
  assert.deepEqual(text(1), ['…'])
  assert.deepEqual(text(2), ['Unavailable'])
  assert.deepEqual(text(3), ['No games'])
  assert.deepEqual(text(4), ['52', 'Few games'])
  assert.equal(scoresOf(rows[0].info)[0].children[0].style.color, '#a09b8c')
  assert.equal(scoresOf(rows[4].info)[0].children[1].style.color, '#a09b8c')
})

test('scores: the breakdown is a hover card, not a title; nothing outside the custom lobby or without ratings', () => {
  const c = fakeClient()
  const a = seat(c, 0, 0, 111)
  let enabled = true
  const s = startSlotMarks({
    doc: c.doc,
    win: c.win,
    getMarks: () => null,
    getScores: () =>
      enabled
        ? { players: [{ puuid: 'p1', summonerId: 111 }], info: () => ({ state: 'ready', rating: { rating: 55, items: { damage: 60 } } }) }
        : null
  })
  assert.equal(scoresOf(a.info)[0].getAttribute('title'), null)
  assert.equal(cardOf(scoresOf(a.info)[0]).rating, 55)
  enabled = false
  s.tick()
  assert.equal(scoresOf(a.info).length, 0)
  enabled = true
  s.tick()
  assert.equal(scoresOf(a.info).length, 1)
  c.lobby.classes = ['custom-root']
  s.tick()
  assert.equal(scoresOf(a.info).length, 0)
})

test('scores: a throwing getScores is caught', () => {
  const c = fakeClient()
  const warn = console.warn
  console.warn = () => {}
  try {
    startSlotMarks({
      doc: c.doc,
      win: c.win,
      getMarks: () => null,
      getScores: () => {
        throw new Error('boom')
      }
    })
  } finally {
    console.warn = warn
  }
})

// --- wrong team tag

const wrongOf = info => info.querySelectorAll('.' + WRONG_CLASS)

function wrongGlue(c, state, players = [], infos = {}) {
  return startSlotMarks({
    doc: c.doc,
    win: c.win,
    getMarks: () => null,
    getScores: () => (players.length ? { players, info: id => infos[id] } : null),
    getWrong: () => state.wrong
  })
}

test('style: the rank column keeps one line per entry and cuts the end of what does not fit', () => {
  const c = fakeClient()
  seat(c, 0, 0, 111)
  wrongGlue(c, { wrong: [{ summonerId: 111, team: 'red' }] }, [{ puuid: 'p1', summonerId: 111 }], { p1: ready(50) })
  const css = c.doc.head.children.map(n => n.textContent).join('')
  assert.ok(css.includes('li.custom-game-team-member .custom-member-info-right{min-width:0}'))
  assert.ok(css.includes('li.custom-game-team-member .custom-member-info-stats{min-width:0;overflow:hidden}'))
  assert.ok(
    css.includes(
      'li.custom-game-team-member .custom-member-info-stats>span{display:block;min-width:0;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    )
  )
})

test('style: names stay on one line, and the score and tag keep their distance', () => {
  const c = fakeClient()
  const a = seat(c, 0, 0, 111)
  wrongGlue(c, { wrong: [{ summonerId: 111, team: 'red' }] }, [{ puuid: 'p1', summonerId: 111 }], { p1: ready(50) })
  const css = c.doc.head.children.map(n => n.textContent).join('')
  assert.ok(css.includes('.custom-member-name{white-space:nowrap;flex:none;max-width:150px;overflow:hidden;text-overflow:ellipsis}'))
  assert.ok(css.includes('.custom-member-info-left{overflow:visible}'))
  assert.ok(scoresOf(a.info)[0].getAttribute('style').startsWith('margin-left:12px;'))
  assert.ok(wrongOf(a.info)[0].getAttribute('style').startsWith('margin-left:10px;'))
})

test('wrong team: tag goes right after the score, with the right team in the title', () => {
  const c = fakeClient()
  const a = seat(c, 0, 0, 111)
  const state = { wrong: [{ summonerId: 111, team: 'red' }] }
  wrongGlue(c, state, [{ puuid: 'p1', summonerId: 111 }], { p1: ready(50) })
  const tag = wrongOf(a.info)
  assert.equal(tag.length, 1)
  assert.equal(tag[0].textContent, 'Wrong team')
  assert.equal(tag[0].getAttribute('title'), 'Should be on Team 2')
  assert.equal(scoresOf(a.info)[0].nextSibling, tag[0])
  assert.equal(tag[0].getAttribute('style').includes('#e84057'), true)
})

test('wrong team: without a score the tag follows the name', () => {
  const c = fakeClient()
  const a = seat(c, 0, 0, 111)
  wrongGlue(c, { wrong: [{ summonerId: 111, team: 'blue' }] })
  assert.equal(a.nm.nextSibling, wrongOf(a.info)[0])
  assert.equal(wrongOf(a.info)[0].getAttribute('title'), 'Should be on Team 1')
})

test('wrong team: removed when fixed, emptied or the split goes away', () => {
  const c = fakeClient()
  const a = seat(c, 0, 0, 111)
  const b = seat(c, 1, 0, 222)
  const state = { wrong: [{ summonerId: 111, team: 'red' }, { summonerId: 222, team: 'blue' }] }
  const s = wrongGlue(c, state)
  assert.equal(wrongOf(a.info).length + wrongOf(b.info).length, 2)
  state.wrong = [{ summonerId: 222, team: 'blue' }]
  s.tick()
  assert.equal(wrongOf(a.info).length, 0)
  assert.equal(wrongOf(b.info).length, 1)
  c.fill(c.columns[1], 0, true)
  s.tick()
  assert.equal(wrongOf(b.info).length, 0)
  const d = seat(c, 1, 1, 333)
  state.wrong = [{ summonerId: 333, team: 'blue' }]
  s.tick()
  assert.equal(wrongOf(d.info).length, 1)
  state.wrong = null
  s.tick()
  assert.equal(wrongOf(d.info).length, 0)
})

test('wrong team: not rewritten when unchanged, exactly one tag', () => {
  const c = fakeClient()
  const a = seat(c, 0, 0, 111)
  const state = { wrong: [{ summonerId: 111, team: 'red' }] }
  const s = wrongGlue(c, state)
  const writes = a.info.writes
  const tag = wrongOf(a.info)[0]
  s.tick()
  s.tick()
  assert.equal(a.info.writes, writes)
  assert.equal(wrongOf(a.info)[0], tag)
  state.wrong = [{ summonerId: 111, team: 'blue' }]
  s.tick()
  assert.equal(wrongOf(a.info).length, 1)
  assert.equal(wrongOf(a.info)[0].getAttribute('title'), 'Should be on Team 1')
})

test('wrong team: removed when the lobby is not shown', () => {
  const c = fakeClient()
  const a = seat(c, 0, 0, 111)
  const s = wrongGlue(c, { wrong: [{ summonerId: 111, team: 'red' }] })
  c.lobby.classes = ['custom-root']
  s.tick()
  assert.equal(wrongOf(a.info).length, 0)
})

// --- team average in the header

const headerOf = (c, col) => c.lobby.querySelector(col === 0 ? '.custom-game-team-one' : '.custom-game-team-two').querySelector('.team-header')
const avgOf = (c, col) => headerOf(c, col).querySelectorAll('.' + AVG_CLASS)

test('team average: label then toned number inside the header, once every seated player is ready (no games counts as neutral)', () => {
  setLanguage('en')
  const c = fakeClient()
  seat(c, 0, 0, 111)
  seat(c, 0, 1, 222)
  seat(c, 0, 2, 333)
  seat(c, 0, 3, 444)
  c.fill(c.columns[0], 4, true)
  const players = [111, 222, 333, 444].map(id => ({ puuid: 'p' + id, summonerId: id }))
  const infos = { p111: ready(70), p222: ready(51, 'few'), p333: ready(50, 'none'), p444: { state: 'loading' } }
  const s = scoreGlue(c, players, infos)
  assert.equal(avgOf(c, 0).length, 0, 'a rating still loading: no average')
  infos.p444 = ready(73)
  s.tick()
  const span = avgOf(c, 0)
  assert.equal(span.length, 1)
  assert.equal(span[0].parentNode, headerOf(c, 0))
  assert.equal(headerOf(c, 0).textContent, 'TEAM 1')
  const [label, number] = span[0].children
  assert.equal(label.textContent, 'AVG')
  assert.ok(label.getAttribute('style').includes('color:#5b5a56') && label.getAttribute('style').includes('font-size:11px') && label.getAttribute('style').includes('margin-right:4px'))
  assert.equal(number.textContent, '61')
  assert.equal(number.style.color, '#0ac8b9')
  assert.equal(number.style.fontSize, '14px')
  assert.ok(span[0].getAttribute('style').includes('margin-left:12px'))
  assert.equal(avgOf(c, 1).length, 0, 'a column without ratings gets none')
})

test('team average: tones, follows rating and seat changes, one span, removed with the lobby', () => {
  setLanguage('zh-Hans')
  const c = fakeClient()
  seat(c, 1, 0, 111)
  seat(c, 1, 1, 222)
  const infos = { p111: ready(40), p222: ready(44) }
  const s = scoreGlue(c, [{ puuid: 'p111', summonerId: 111 }, { puuid: 'p222', summonerId: 222 }], infos)
  assert.equal(avgOf(c, 1)[0].children[0].textContent, '均分')
  assert.equal(avgOf(c, 1)[0].children[1].textContent, '42')
  assert.equal(avgOf(c, 1)[0].children[1].style.color, '#e84057')
  const el = avgOf(c, 1)[0]
  const writes = headerOf(c, 1).writes
  s.tick()
  assert.equal(avgOf(c, 1)[0], el)
  assert.equal(headerOf(c, 1).writes, writes, 'unchanged: not rewritten')
  infos.p111 = ready(50)
  s.tick()
  assert.equal(avgOf(c, 1).length, 1)
  assert.equal(avgOf(c, 1)[0].children[1].textContent, '47')
  assert.equal(avgOf(c, 1)[0].children[1].style.color, '#c8aa6e')
  c.fill(c.columns[1], 0, true)
  s.tick()
  assert.equal(avgOf(c, 1)[0].children[1].textContent, '44')
  c.fill(c.columns[1], 1, true)
  s.tick()
  assert.equal(avgOf(c, 1).length, 0)
  infos.p111 = ready(80)
  seat(c, 1, 0, 111)
  s.tick()
  assert.equal(avgOf(c, 1)[0].children[1].style.color, '#0ac8b9')
  c.lobby.classes = ['custom-root']
  s.tick()
  assert.equal(c.doc.querySelectorAll('.' + AVG_CLASS).length, 0)
  setLanguage('en')
})

test('team average: stop removes it, and a column without a header is skipped', () => {
  const c = fakeClient()
  seat(c, 0, 0, 111)
  const s = scoreGlue(c, [{ puuid: 'p1', summonerId: 111 }], { p1: ready(55) })
  assert.equal(avgOf(c, 0).length, 1)
  s.stop()
  assert.equal(avgOf(c, 0).length, 0)
  const d = fakeClient()
  seat(d, 0, 0, 111)
  headerOf(d, 0).remove()
  assert.doesNotThrow(() => scoreGlue(d, [{ puuid: 'p1', summonerId: 111 }], { p1: ready(55) }))
})

test('columnAverage: rounds the mean of the seated, ready, rated players', () => {
  const c = fakeClient()
  seat(c, 0, 0, 111)
  seat(c, 0, 1, 222)
  const players = [{ puuid: 'a', summonerId: 111 }, { puuid: 'b', summonerId: 222 }]
  const col = c.lobby.querySelector('.custom-game-team-one')
  assert.equal(columnAverage(col, players, id => ({ a: ready(50), b: ready(51) })[id]), 51)
  assert.equal(columnAverage(col, players, () => undefined), null)
  assert.equal(columnAverage(col, players, id => ({ a: ready(50) })[id]), null, 'one missing rating: no average')
  assert.equal(columnAverage(col, players, id => ({ a: ready(50), b: ready(50, 'none') })[id]), 50, 'no games counts as 50')
})

test('the lobby header and the preview use one average rule', () => {
  const c = fakeClient()
  seat(c, 0, 0, 111)
  seat(c, 0, 1, 222)
  const players = [{ puuid: 'a', summonerId: 111 }, { puuid: 'b', summonerId: 222 }]
  const infos = { a: ready(66), b: ready(50, 'none') }
  const col = c.lobby.querySelector('.custom-game-team-one')
  assert.equal(columnAverage(col, players, id => infos[id]), teamAverageOf(['a', 'b'], id => infos[id]))
})

// --- KDA and play style after the score

const KDA = { kills: 20, deaths: 10, assists: 14, games: 4 }
const rich = (kda, champions) => ({ state: 'ready', rating: { rating: 52, mark: null, kda, champions } })
const metaOf = info => info.querySelectorAll('.' + META_CLASS)
const metaText = el => el.children.map(c => c.textContent).join('')

function metaGlue(c, players, infos, types, wrong) {
  return startSlotMarks({
    doc: c.doc,
    win: c.win,
    getMarks: () => null,
    getScores: () => ({ players, info: id => infos[id], type: id => types[id] }),
    getWrong: () => (wrong ? wrong.list : null)
  })
}

test('meta: KDA then style after the score, values and separator styled, parts omitted while unknown', () => {
  setLanguage('en')
  const c = fakeClient()
  const a = seat(c, 0, 0, 111)
  const types = {}
  const s = metaGlue(c, [{ puuid: 'p1', summonerId: 111 }], { p1: rich(KDA, { 1: 3, 2: 1 }) }, types)
  assert.equal(metaOf(a.info).length, 1)
  assert.equal(metaText(metaOf(a.info)[0]), 'KDA 3.4')
  assert.equal(scoresOf(a.info)[0].nextSibling, metaOf(a.info)[0])
  const style = metaOf(a.info)[0].getAttribute('style')
  for (const piece of ['margin-left:8px', 'font-size:11px', 'font-weight:600', 'color:#a09b8c', 'white-space:nowrap', 'flex:none']) {
    assert.ok(style.includes(piece), piece)
  }
  types[1] = 'melee'
  types[2] = 'ranged'
  s.tick()
  const meta = metaOf(a.info)[0]
  assert.equal(metaOf(a.info).length, 1)
  assert.equal(metaText(meta), 'KDA 3.4·Frontline')
  assert.deepEqual(meta.children.map(x => x.style.color || ''), ['', '#cdbe91', '', '#cdbe91'])
  assert.equal(meta.children[2].getAttribute('style'), 'margin:0 5px;color:#785a28')
  const writes = a.info.writes
  s.tick()
  assert.equal(metaOf(a.info)[0], meta)
  assert.equal(a.info.writes, writes)
  setLanguage('zh-Hans')
  s.tick()
  assert.equal(metaText(metaOf(a.info)[0]), 'KDA 3.4·前排')
  setLanguage('en')
})

test('meta: none without a known part, and removed when the rating or the seat goes', () => {
  setLanguage('en')
  const c = fakeClient()
  const a = seat(c, 0, 0, 111)
  const infos = { p1: { state: 'loading' } }
  const s = metaGlue(c, [{ puuid: 'p1', summonerId: 111 }], infos, {})
  assert.equal(metaOf(a.info).length, 0)
  infos.p1 = rich({ kills: 0, deaths: 0, assists: 0, games: 0 }, { 1: 5 })
  s.tick()
  assert.equal(metaOf(a.info).length, 0)
  infos.p1 = rich(KDA, {})
  s.tick()
  assert.equal(metaOf(a.info).length, 1)
  c.fill(c.columns[0], 0, true)
  s.tick()
  assert.equal(c.doc.querySelectorAll('.' + META_CLASS).length, 0)
  const d = seat(c, 0, 1, 111)
  s.tick()
  assert.equal(metaOf(d.info).length, 1)
  c.lobby.classes = ['custom-root']
  s.tick()
  assert.equal(c.doc.querySelectorAll('.' + META_CLASS).length, 0)
})

test('meta: sits between the score and the wrong team tag, also when it arrives later', () => {
  setLanguage('en')
  const c = fakeClient()
  const a = seat(c, 0, 0, 111)
  const infos = { p1: { state: 'loading' } }
  const s = metaGlue(c, [{ puuid: 'p1', summonerId: 111 }], infos, {}, { list: [{ summonerId: 111, team: 'red' }] })
  assert.equal(scoresOf(a.info)[0].nextSibling, wrongOf(a.info)[0])
  infos.p1 = rich(KDA, {})
  s.tick()
  const kids = a.info.children.map(x => x.classes[0])
  assert.deepEqual(kids.slice(1, 4), [SCORE_CLASS, META_CLASS, WRONG_CLASS])
})

// --- which member each row shows: worked out per team from the lobby's team lists

const P = {
  king: { puuid: 'p1', summonerId: 111 },
  lusty: { puuid: 'p2', summonerId: 222 },
  cy: { puuid: 'p3', summonerId: 333 }
}
const NAMES = { p1: 'King Qube#NA1', p2: 'Lusty Senpai#Sona', p3: 'Cy#EUW' }

function teamGlue(c, seats, infos, { wrong = null, names = NAMES } = {}) {
  const players = [...seats.blue, ...seats.red].filter(Boolean)
  return startSlotMarks({
    doc: c.doc,
    win: c.win,
    getMarks: () => null,
    getScores: () => ({ players, info: id => infos[id] }),
    getWrong: () => wrong,
    getRoster: () => ({ seats, nameOf: puuid => names[puuid] || '' })
  })
}

const scoreText = info => (scoresOf(info)[0] ? scoresOf(info)[0].children[0].textContent : null)
const avgText = (c, col) => {
  const span = avgOf(c, col)[0]
  return span ? span.children[1].textContent : null
}

test('teams: a reused row element with a stale id still shows its own player', () => {
  // On 2026-12-09 both Team 2 rows carried Lusty Senpai's id: King Qube's row
  // showed Lusty's rating, KDA and wrong-team tag although he sat right.
  const c = fakeClient()
  const king = seat(c, 1, 0, 222, 'King Qube')
  const lusty = seat(c, 1, 1, 222, 'Lusty Senpai')
  teamGlue(c, { blue: [], red: [P.king, P.lusty] }, { p1: ready(61), p2: ready(50) }, {
    wrong: [{ puuid: 'p2', summonerId: 222, team: 'blue' }]
  })
  assert.equal(scoreText(king.info), '61')
  assert.equal(scoreText(lusty.info), '50')
  assert.equal(wrongOf(king.info).length, 0)
  assert.equal(wrongOf(lusty.info).length, 1)
})

test('teams: rows follow the displayed name even when the seat order differs', () => {
  const c = fakeClient()
  const lusty = seat(c, 0, 0, 0, 'Lusty Senpai')
  const king = seat(c, 0, 1, 0, 'King Qube')
  teamGlue(c, { blue: [P.king, P.lusty], red: [] }, { p1: ready(61), p2: ready(50) })
  assert.equal(scoreText(lusty.info), '50')
  assert.equal(scoreText(king.info), '61')
})

test('teams: names compare without case, invisible marks or odd spaces', () => {
  const c = fakeClient()
  const king = seat(c, 0, 0, 0, '\u200eking\u00a0qube ')
  const lusty = seat(c, 0, 1, 0, 'Lusty\u3000Senpai')
  teamGlue(c, { blue: [P.lusty, P.king], red: [] }, { p1: ready(61), p2: ready(50) })
  assert.equal(scoreText(king.info), '61')
  assert.equal(scoreText(lusty.info), '50')
})

test('teams: rows whose name matches nobody take the remaining seats in order', () => {
  const c = fakeClient()
  const a = seat(c, 0, 0, 0, 'King Qube')
  const b = seat(c, 0, 1, 0, '???')
  const d = seat(c, 0, 2, 0, '!!!')
  teamGlue(c, { blue: [P.lusty, P.king, P.cy], red: [] }, { p1: ready(61), p2: ready(50), p3: ready(44) }, {
    names: { p1: 'King Qube#NA1' }
  })
  assert.equal(scoreText(a.info), '61')
  assert.equal(scoreText(b.info), '50')
  assert.equal(scoreText(d.info), '44')
})

test('teams: a bot seat takes its place in the order and shows nothing', () => {
  const c = fakeClient()
  const bot = seat(c, 1, 0, 0, 'Annie Bot')
  const king = seat(c, 1, 1, 0, 'Somebody')
  teamGlue(c, { blue: [], red: [null, P.king] }, { p1: ready(61) }, { names: {} })
  assert.equal(scoresOf(bot.info).length, 0)
  assert.equal(scoreText(king.info), '61')
})

test('teams: a team member is shown on one row at most, and only in their own team', () => {
  const c = fakeClient()
  const a = seat(c, 0, 0, 111, 'King Qube')
  const b = seat(c, 1, 0, 111, 'King Qube')
  teamGlue(c, { blue: [], red: [P.king] }, { p1: ready(61) })
  assert.equal(scoresOf(a.info).length, 0)
  assert.equal(scoreText(b.info), '61')
})

test('teams: the header average comes from the team list, not from the rows', () => {
  const c = fakeClient()
  seat(c, 1, 0, 222, 'King Qube')
  teamGlue(c, { blue: [], red: [P.king, P.lusty] }, { p1: ready(61), p2: ready(50) })
  assert.equal(avgText(c, 1), '56')
})
