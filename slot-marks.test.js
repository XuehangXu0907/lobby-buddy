import test from 'node:test'
import assert from 'node:assert/strict'
import { slotMarks, startSlotMarks, MARK_CLASS, SCORE_CLASS, WRONG_CLASS } from './slot-marks.js'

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

test('scores: the breakdown is the title; nothing outside the custom lobby or without ratings', () => {
  const c = fakeClient()
  const a = seat(c, 0, 0, 111)
  let enabled = true
  const s = startSlotMarks({
    doc: c.doc,
    win: c.win,
    getMarks: () => null,
    getScores: () => (enabled ? { players: [{ puuid: 'p1', summonerId: 111 }], info: () => ready(55) } : null)
  })
  assert.equal(typeof scoresOf(a.info)[0].getAttribute('title'), 'string')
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

test('style: names stay on one line, and the score and tag keep their distance', () => {
  const c = fakeClient()
  const a = seat(c, 0, 0, 111)
  wrongGlue(c, { wrong: [{ summonerId: 111, team: 'red' }] }, [{ puuid: 'p1', summonerId: 111 }], { p1: ready(50) })
  const css = c.doc.head.children.map(n => n.textContent).join('')
  assert.ok(css.includes('.custom-member-name{white-space:nowrap;flex:none}'))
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
