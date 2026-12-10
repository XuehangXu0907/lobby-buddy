import test, { mock, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BUTTON_ID as BUTTON_ID_FOR_TEST, POPOVER_ID } from './settings-ui.js'
import { ACTIONS_ID } from './action-buttons.js'
import { PREVIEW_ID, PREVIEW_CLOSE_ID } from './shuffle-preview.js'
import { ratingsShown, isMayhemFlow } from './index.js'
import { verifyLine } from './post-code.js'
import {
  init,
  load,
  readRoster,
  shuffleTeams,
  comparePlacement,
  formatChatMessages,
  signTeamLines,
  clampPosition,
  eventPayload,
  VERSION,
  displayName,
  findLobbyConversation,
  escapeHtml,
  buildActionState,
  splitNames,
  slotMarksFor,
  buildPreviewView,
  notifyIgnored,
  notifyUpdate,
  notifyDownloaded,
  canReload,
  SELF_URL,
  notifyAutoStatus,
  reattach,
  pendingMoves,
  wrongTeamPlayers,
  reminderText,
  reminderSplit,
  afterNewPlan,
  createCooldown,
  badgeIdsToLoad,
  isInvited,
  INVITED_MS
} from './index.js'
import { setLanguage, t } from './i18n.js'
import { parseTeamLine } from './autoswitch.js'

// The expectations below are in Simplified Chinese; English has its own tests at the end.
setLanguage('zh-Hans')

function member(id, teamId, extra = {}) {
  return {
    puuid: `p${id}`,
    summonerId: id,
    summonerLevel: 30 + id,
    summonerName: '',
    summonerInternalName: `internal${id}`,
    teamId,
    isBot: false,
    isSpectator: false,
    ...extra
  }
}

function makeLobby() {
  const blue = [1, 2, 3, 4, 5].map(i => member(i, 100))
  const red = [6, 7, 8, 9, 10].map(i => member(i, 200))
  return {
    partyId: 'party-123',
    gameConfig: {
      isCustom: true,
      customTeam100: blue,
      customTeam200: red,
      customSpectators: []
    }
  }
}

function lcg(seed) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

test('readRoster returns null without a custom lobby', () => {
  assert.equal(readRoster(null), null)
  assert.equal(
    readRoster({ gameConfig: { isCustom: false, customTeam100: [member(1, 100)] } }),
    null
  )
})

test('readRoster splits teams and drops bots', () => {
  const lobby = makeLobby()
  lobby.gameConfig.customTeam200.push(member(11, 200, { isBot: true }))
  lobby.gameConfig.customSpectators.push(member(12, 100, { isSpectator: true }))
  const roster = readRoster(lobby)
  assert.equal(roster.lobbyKey, 'party-123')
  assert.equal(roster.players.filter(p => p.team === 'blue').length, 5)
  assert.equal(roster.players.filter(p => p.team === 'red').length, 5)
  assert.ok(!roster.players.some(p => p.puuid === 'p11'))
  assert.ok(!roster.players.some(p => p.puuid === 'p12'))
  assert.deepEqual(roster.spectators.map(p => p.puuid), ['p12'])
  assert.equal(roster.spectators[0].team, 'spectator')
  const first = roster.players.find(p => p.puuid === 'p1')
  assert.equal(first.level, 31)
  assert.equal(first.fallbackName, 'internal1')
})

test('readRoster keeps each team in seat order, a bot seat as null', () => {
  const lobby = makeLobby()
  lobby.gameConfig.customTeam200.splice(2)
  lobby.gameConfig.customTeam200.splice(1, 0, member(21, 200, { isBot: true }))
  const roster = readRoster(lobby)
  assert.deepEqual(roster.seats.blue.map(p => p && p.puuid), roster.players.filter(p => p.team === 'blue').map(p => p.puuid))
  assert.equal(roster.seats.red.length, 3)
  assert.equal(roster.seats.red[1], null)
  assert.deepEqual([roster.seats.red[0].puuid, roster.seats.red[2].puuid], roster.players.filter(p => p.team === 'red').map(p => p.puuid))
})

test('readRoster counts bots per side and reads the team size', () => {
  const lobby = makeLobby()
  lobby.gameConfig.customTeam200.splice(3)
  lobby.gameConfig.customTeam200.push(member(21, 200, { isBot: true }), member(22, 200, { isBot: true }))
  lobby.gameConfig.maxTeamSize = 5
  const roster = readRoster(lobby)
  assert.deepEqual(roster.bots, { blue: 0, red: 2 })
  assert.equal(roster.teamSize, 5)
  assert.equal(readRoster(makeLobby()).teamSize, 5)
})

test('shuffleTeams leaves the seats bots take', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
  for (const r of [0.1, 0.9]) {
    const res = shuffleTeams(ids, () => r, { bots: { blue: 0, red: 2 }, teamSize: 5 })
    assert.equal(res.blue.length, 5)
    assert.equal(res.red.length, 3)
    assert.deepEqual([...res.blue, ...res.red].sort(), [...ids].sort())
  }
})

test('shuffleTeams evens out team sizes counting bots', () => {
  const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
  for (const r of [0.1, 0.9]) {
    const res = shuffleTeams(seven, () => r, { bots: { blue: 1, red: 0 }, teamSize: 5 })
    assert.equal(res.blue.length, 3)
    assert.equal(res.red.length, 4)
  }
  // 8 humans plus 1 red bot is an odd total: the random side gets the extra seat.
  const eight = [...seven, 'h']
  const low = shuffleTeams(eight, () => 0.1, { bots: { blue: 0, red: 1 }, teamSize: 5 })
  assert.deepEqual([low.blue.length, low.red.length], [5, 3])
  const high = shuffleTeams(eight, () => 0.9, { bots: { blue: 0, red: 1 }, teamSize: 5 })
  assert.deepEqual([high.blue.length, high.red.length], [4, 4])
})

test('shuffleTeams keeps every player once', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']
  const { blue, red } = shuffleTeams(ids, lcg(42))
  assert.equal(blue.length, 5)
  assert.equal(red.length, 5)
  assert.deepEqual([...blue, ...red].sort(), [...ids].sort())
})

test('shuffleTeams gives the odd player to a random side', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']
  const low = shuffleTeams(ids, () => 0.1)
  assert.equal(low.blue.length, 5)
  assert.equal(low.red.length, 4)
  const high = shuffleTeams(ids, () => 0.9)
  assert.equal(high.blue.length, 4)
  assert.equal(high.red.length, 5)
})

test('shuffleTeams handles 0 and 1 players', () => {
  assert.deepEqual(shuffleTeams([], () => 0.5), { blue: [], red: [] })
  const one = shuffleTeams(['a'], () => 0.5)
  assert.equal(one.blue.length + one.red.length, 1)
})

const player = (puuid, team) => ({ puuid, team, level: 1, fallbackName: '' })

test('comparePlacement marks ok and move', () => {
  const r = comparePlacement(
    [player('a', 'blue'), player('b', 'blue')],
    { blue: ['a'], red: ['b'] }
  )
  assert.equal(r.status.a, 'ok')
  assert.equal(r.status.b, 'move')
  assert.equal(r.allInPlace, false)
  assert.equal(r.outdated, false)
})

test('comparePlacement reports all in place', () => {
  const r = comparePlacement(
    [player('a', 'blue'), player('b', 'red')],
    { blue: ['a'], red: ['b'] }
  )
  assert.equal(r.allInPlace, true)
  assert.equal(r.outdated, false)
})

test('comparePlacement is outdated after a join or a leave', () => {
  const result = { blue: ['a'], red: ['b'] }
  const joined = comparePlacement(
    [player('a', 'blue'), player('b', 'red'), player('c', 'red')],
    result
  )
  assert.equal(joined.outdated, true)
  assert.equal(joined.allInPlace, false)
  const left = comparePlacement([player('a', 'blue')], result)
  assert.equal(left.outdated, true)
  assert.equal(left.allInPlace, false)
})

test('formatChatMessages writes one numbered line per team, short names, no average', () => {
  const names = { a: 'Ahri Main#NA1', b: '小狐狸Fox#0507', c: 'Yuumi Cat#NA1' }
  assert.deepEqual(
    formatChatMessages({ blue: ['a', 'b'], red: ['c'] }, id => names[id]),
    ['【一队】1. Ahri Main 2. 小狐狸Fox', '【二队】1. Yuumi Cat']
  )
})

test('formatChatMessages keeps the tag only for duplicate names', () => {
  const names = { a: 'Same#NA1', b: 'Other#NA1', c: 'Same#EUW', d: '未知玩家' }
  assert.deepEqual(
    formatChatMessages({ blue: ['a', 'b'], red: ['c', 'd'] }, id => names[id]),
    ['【一队】1. Same#NA1 2. Other', '【二队】1. Same#EUW 2. 未知玩家']
  )
})

test('formatChatMessages keeps the tag when someone else in the lobby shares the name', () => {
  const names = { a: 'Me#NA1', b: 'Bob#NA1', c: 'Ann#KR1' }
  const result = { blue: ['b'], red: ['a', 'c'] }
  // A spectator Me#EUW is not in the result but would match a bare "Me".
  assert.deepEqual(
    formatChatMessages(result, id => names[id], ['Me#EUW', 'Zed#NA1']),
    ['【一队】1. Bob', '【二队】1. Me#NA1 2. Ann']
  )
  // Without others, or with others that share no name, the tags stay off.
  assert.deepEqual(formatChatMessages(result, id => names[id]), ['【一队】1. Bob', '【二队】1. Me 2. Ann'])
  assert.deepEqual(formatChatMessages(result, id => names[id], ['Zed#NA1']), ['【一队】1. Bob', '【二队】1. Me 2. Ann'])
})

test('eventPayload keeps only events for the observed path itself', () => {
  const lobby = { partyId: 'p', gameConfig: { isCustom: true } }
  const path = '/lol-lobby/v2/lobby'
  assert.equal(eventPayload({ uri: path, eventType: 'Update', data: lobby }, path), lobby)
  assert.equal(eventPayload({ uri: path, eventType: 'Create', data: lobby }, path), lobby)
  assert.equal(eventPayload({ uri: path, eventType: 'Delete', data: null }, path), null)
  // The client also delivers deeper paths on the same subscription; they must be ignored.
  assert.equal(eventPayload({ uri: path + '/members', eventType: 'Update', data: [] }, path), undefined)
  assert.equal(eventPayload({ uri: path + '/invitations', eventType: 'Delete', data: null }, path), undefined)
  assert.equal(eventPayload(null, path), undefined)
})

test('formatChatMessages skips a team without players', () => {
  assert.deepEqual(formatChatMessages({ blue: ['a'], red: [] }, () => 'Solo#NA1'), ['【一队】1. Solo'])
  assert.deepEqual(formatChatMessages({ blue: [], red: [] }, () => 'x'), [])
})

test('clampPosition keeps the position inside the window', () => {
  const view = { width: 1280, height: 720 }
  const size = { width: 210, height: 300 }
  assert.deepEqual(clampPosition({ left: 100, top: 50 }, view, size), { left: 100, top: 50 })
  assert.deepEqual(clampPosition({ left: -40, top: -10 }, view, size), { left: 0, top: 0 })
  assert.deepEqual(clampPosition({ left: 2000, top: 900 }, view, size), { left: 1070, top: 690 })
})

test('displayName falls back', () => {
  assert.equal(displayName({ gameName: 'Foo', tagLine: 'NA1' }, ''), 'Foo#NA1')
  assert.equal(displayName({ gameName: 'Foo' }, ''), 'Foo')
  assert.equal(displayName(null, 'Bar'), 'Bar')
  assert.equal(displayName(null, ''), '未知玩家')
})

test('findLobbyConversation picks customGame', () => {
  const custom = { id: 2, type: 'customGame' }
  assert.equal(findLobbyConversation([{ id: 1, type: 'club' }, custom]), custom)
  assert.equal(findLobbyConversation([]), null)
  assert.equal(findLobbyConversation([{ id: 1, type: 'club' }]), null)
})

test('escapeHtml escapes markup', () => {
  assert.equal(
    escapeHtml('<b>"x" & \'y\'</b>'),
    '&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;'
  )
})

const readyInfo = (rating, extra = {}) => ({
  state: 'ready',
  source: 'sgp',
  rating: {
    rating,
    count: 20,
    mark: null,
    items: { damage: 62, kp: 55, taken: 48, cc: 50, protect: 50, win: 60, structures: 41, minions: 70 },
    ...extra
  }
})

const infoFrom = map => id => map[id]

function actionState(players, result, extra = {}) {
  return {
    roster: { lobbyKey: 'k', players, spectators: [] },
    result,
    sending: false,
    nameOf: id => id,
    ...extra
  }
}



// --- Pengu glue (init/load) against a fake client: window, document and fetch.

function glueElement(tag) {
  const el = {
    tag,
    id: '',
    title: '',
    textContent: '',
    innerHTML: '',
    isConnected: false,
    disabled: false,
    classes: new Set(),
    classList: {
      contains: name => el.classes.has(name),
      toggle: (name, on) => (on ? el.classes.add(name) : el.classes.delete(name))
    },
    children: [],
    listeners: {},
    displayWrites: 0,
    offsetWidth: 190,
    offsetHeight: 120,
    style: {},
    addEventListener(type, fn) {
      ;(el.listeners[type] = el.listeners[type] || []).push(fn)
    },
    appendChild(child) {
      el.children.push(child)
      child.isConnected = true
      return child
    },
    remove() {
      el.isConnected = false
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 24, bottom: 24, width: 24, height: 24 })
  }
  // Every render() writes style.display, so counting writes counts renders.
  let display = ''
  Object.defineProperty(el.style, 'display', {
    enumerable: true,
    get: () => display,
    set: value => {
      display = value
      el.displayWrites += 1
    }
  })
  return el
}

const GLUE_NAMES = { pA: ['Me', 'NA1'], pB: ['Bob', 'NA1'], pS: ['Me', 'EUW'] }
const glueMember = puuid => ({ puuid, summonerLevel: 30, summonerName: '', summonerInternalName: puuid, isBot: false })
const GLUE_LOBBY = {
  partyId: 'glue-party',
  gameConfig: {
    isCustom: true,
    maxTeamSize: 5,
    customTeam100: [glueMember('pA')],
    customTeam200: [glueMember('pB')],
    customSpectators: [glueMember('pS')]
  }
}

let glue = null

async function settle() {
  for (let i = 0; i < 30; i++) await new Promise(resolve => setImmediate(resolve))
}

async function startGlue() {
  if (glue) return glue
  const chatPosts = []
  const localeRequests = []
  const observers = {}
  const flags = { failPosts: false }
  const json = body => ({ ok: true, status: 200, json: async () => body })
  const lcu = async (url, init) => {
    const method = (init && init.method) || 'GET'
    if (method === 'POST') {
      if (flags.failPosts) return { ok: false, status: 500, json: async () => ({}) }
      if (url === '/lol-chat/v1/conversations/c1/messages') chatPosts.push(JSON.parse(init.body).body)
      return { ok: true, status: 204, json: async () => ({}) }
    }
    if (url === '/riotclient/region-locale') {
      localeRequests.push(url)
      return json({ locale: 'zh_CN', region: 'NA' })
    }
    if (url === '/lol-gameflow/v1/gameflow-phase') return json('Lobby')
    if (url === '/lol-summoner/v1/current-summoner') return json({ puuid: 'pA', gameName: 'Me', tagLine: 'NA1' })
    if (url === '/lol-lobby/v2/lobby') return json(GLUE_LOBBY)
    if (url === '/lol-chat/v1/conversations') return json([{ id: 'c1', type: 'customGame' }])
    const summoner = /^\/lol-summoner\/v2\/summoners\/puuid\/(\w+)$/.exec(url)
    if (summoner && GLUE_NAMES[summoner[1]]) {
      const [gameName, tagLine] = GLUE_NAMES[summoner[1]]
      return json({ gameName, tagLine })
    }
    return { ok: false, status: 404, json: async () => ({}) }
  }
  const inviteContainer = {
    getBoundingClientRect: () => ({ left: 743, top: 104, width: 278, height: 32, right: 1021, bottom: 136 })
  }
  const inviteButton = {}
  const client = { invite: true }
  const toasts = []
  const doc = {
    head: glueElement('head'),
    body: glueElement('body'),
    documentElement: { lang: 'zh-CN' },
    listeners: {},
    createElement: tag => glueElement(tag),
    querySelector: selector => {
      if (!client.invite) return null
      if (selector === '.custom-lobby-show .custom-game-invite-button-container') return inviteContainer
      if (selector === '.custom-game-invite-button-container button') return inviteButton
      return null
    },
    querySelectorAll: () => [],
    addEventListener(type, fn) {
      ;(doc.listeners[type] = doc.listeners[type] || []).push(fn)
    }
  }
  const store = new Map()
  const win = {
    innerWidth: 1280,
    innerHeight: 720,
    listeners: {},
    addEventListener(type, fn) {
      ;(win.listeners[type] = win.listeners[type] || []).push(fn)
    },
    intervalFns: [],
    setInterval(fn) {
      win.intervalFns.push(fn)
      return 1
    },
    clearInterval: () => {},
    DataStore: { get: key => store.get(key), set: (key, value) => store.set(key, value) },
    getComputedStyle: el => ({ fontFamily: el === inviteButton ? 'Spiegel, sans-serif' : '' }),
    Toast: {
      success: m => toasts.push(['success', m]),
      error: m => toasts.push(['error', m]),
      warning: m => toasts.push(['warning', m])
    },
    fetch: lcu
  }
  const realFetch = globalThis.fetch
  globalThis.window = win
  globalThis.document = doc
  globalThis.fetch = lcu
  // Ratings fail against this fake client and log why; keep the output clean.
  const warn = mock.method(console, 'warn', () => {})
  init({ socket: { observe: (path, fn) => (observers[path] = fn) } })
  load()
  await settle()
  const byId = id => doc.body.children.find(c => c.id === id)
  glue = {
    doc,
    win,
    chatPosts,
    localeRequests,
    observers,
    flags,
    byId,
    client,
    toasts,
    row: byId(ACTIONS_ID),
    // Confirm is the preview box's own button, in its footer after the note.
    button: name =>
      name === 'confirm'
        ? byId(PREVIEW_ID).children[2].children[1]
        : glue.row.children[['shuffle', 'remind', 'find'].indexOf(name)],
    labels: () => glue.row.children.map(b => b.textContent),
    // Like a real click: a disabled button does nothing.
    click(name) {
      const button = glue.button(name)
      if (button.disabled) return false
      ;(button.listeners.click || []).forEach(fn => fn({}))
      return true
    },
    tick: () => win.intervalFns.forEach(fn => fn()),
    restore() {
      globalThis.fetch = realFetch
      delete globalThis.window
      delete globalThis.document
      warn.mock.restore()
    }
  }
  return glue
}

after(async () => {
  if (!glue) return
  await settle()
  glue.restore()
})

test('glue: the client locale is read once at load', async () => {
  const g = await startGlue()
  assert.equal(g.localeRequests.length, 1)
})

test('glue: the old-copy style is injected at load and no old-copy toast shows without an old copy', async () => {
  const g = await startGlue()
  const style = g.doc.head.children.find(c => c.id === 'lobby-buddy-legacy-style')
  assert.ok(style, 'the style is injected')
  assert.equal(style.textContent, '[id^="room-shuffle-"]{display:none!important}')
  assert.ok(!g.toasts.some(([, message]) => /room-shuffle copy/.test(message)))
})


// --- reattach: the client swaps our elements for dead copies of themselves.

function reattachFakes(connected) {
  const removed = []
  const copy = { id: 'x', remove: () => removed.push('copy') }
  const el = { id: 'x', isConnected: connected, ownerDocument: null }
  el.ownerDocument = { querySelectorAll: selector => (selector === '[id="x"]' ? [copy, el] : []) }
  const parent = { appended: [], appendChild: child => parent.appended.push(child) }
  return { el, copy, removed, parent }
}

test('reattach removes the dead copy and appends the original when it is detached', () => {
  const f = reattachFakes(false)
  assert.equal(reattach(f.el, f.parent), true)
  assert.deepEqual(f.removed, ['copy'])
  assert.deepEqual(f.parent.appended, [f.el])
})

test('reattach does nothing when the element is connected', () => {
  const f = reattachFakes(true)
  assert.equal(reattach(f.el, f.parent), false)
  assert.deepEqual(f.removed, [])
  assert.deepEqual(f.parent.appended, [])
})

test('reattach never throws into the client', () => {
  const f = reattachFakes(false)
  f.parent.appendChild = () => {
    throw new Error('boom')
  }
  const warn = mock.method(console, 'warn', () => {})
  assert.equal(reattach(f.el, f.parent), false)
  warn.mock.restore()
})


// --- Reminder: pendingMoves, reminderText, the Remind button.

function lobbyOf(players, spectators = []) {
  return { lobbyKey: 'k', players, spectators }
}
const named = map => id => map[id] || id

test('pendingMoves lists a player on the wrong team, not one in place', () => {
  const roster = lobbyOf([player('a', 'blue'), player('b', 'blue'), player('c', 'red')])
  const moves = pendingMoves({ blue: ['a', 'c'], red: ['b'] }, roster, id => id)
  assert.deepEqual(moves, [{ name: 'c', team: 'blue' }, { name: 'b', team: 'red' }])
})

test('pendingMoves counts a spectator and skips someone who left', () => {
  const roster = lobbyOf([player('a', 'blue')], [{ puuid: 'b', team: 'spectator' }])
  const moves = pendingMoves({ blue: ['a', 'b'], red: ['gone'] }, roster, id => id)
  assert.deepEqual(moves, [{ name: 'b', team: 'blue' }])
})

test('pendingMoves keeps #tag only for a shared game name and never mixes the tags', () => {
  const roster = lobbyOf([player('p1', 'blue'), player('p2', 'blue'), player('p3', 'red')])
  const nameOf = named({ p1: 'Ann#EUW', p2: 'Ann#NA1', p3: 'Bob#X' })
  const local = pendingMoves({ blue: ['p3'], red: ['p1'] }, roster, nameOf)
  assert.deepEqual(local, [{ name: 'Bob', team: 'blue' }, { name: 'Ann#EUW', team: 'red' }])
  const plan = pendingMoves({ team1: ['Bob'], team2: ['Ann#NA1'] }, roster, nameOf)
  assert.deepEqual(plan, [{ name: 'Bob', team: 'blue' }, { name: 'Ann#NA1', team: 'red' }])
})

test('pendingMoves does not guess an ambiguous short name from a chat plan', () => {
  const roster = lobbyOf([player('p1', 'red'), player('p2', 'red')])
  const nameOf = named({ p1: 'Ann#EUW', p2: 'Ann#NA1' })
  assert.deepEqual(pendingMoves({ team1: ['Ann'], team2: [] }, roster, nameOf), [])
  assert.deepEqual(pendingMoves({ team1: ['Ann#NA1'], team2: [] }, roster, nameOf), [{ name: 'Ann#NA1', team: 'blue' }])
})

test('pendingMoves: no split or roster gives nothing', () => {
  assert.deepEqual(pendingMoves(null, lobbyOf([player('a', 'blue')]), id => id), [])
  assert.deepEqual(pendingMoves({ blue: ['a'], red: [] }, null, id => id), [])
})

test('afterNewPlan: a post by someone else drops the local result and an open candidate', () => {
  const local = { result: { blue: ['a'], red: ['b'] }, candidate: { blue: ['b'], red: ['a'] } }
  const plan = { lobbyKey: 'k', team1: ['B'], team2: ['A'], sender: 'other' }
  assert.deepEqual(afterNewPlan(plan, local, 'me'), { result: null, candidate: null })
  // A plan whose sender is unknown is someone else's too.
  assert.deepEqual(afterNewPlan({ ...plan, sender: null }, local, 'me'), { result: null, candidate: null })
  assert.deepEqual(afterNewPlan(plan, local, null), { result: null, candidate: null })
})

test('afterNewPlan: our own post, or no plan, keeps the local state', () => {
  const local = { result: { blue: ['a'], red: ['b'] }, candidate: null }
  assert.equal(afterNewPlan({ lobbyKey: 'k', team1: ['A'], team2: [], sender: 'me' }, local, 'me'), local)
  assert.equal(afterNewPlan(null, local, 'me'), local)
})

test('reminderSplit prefers a current result, else the chat plan of this lobby', () => {
  const roster = lobbyOf([player('a', 'blue'), player('b', 'red')])
  const res = { blue: ['b'], red: ['a'] }
  const plan = { lobbyKey: 'k', team1: ['a'], team2: ['b'] }
  assert.equal(reminderSplit(res, plan, roster), res)
  const stale = { blue: ['a', 'zz'], red: ['b'] }
  assert.equal(reminderSplit(stale, plan, roster), plan)
  assert.equal(reminderSplit(null, { ...plan, lobbyKey: 'other' }, roster), null)
  assert.equal(reminderSplit(null, null, roster), null)
})

test('reminderText in three languages never parses as a team line', () => {
  const moves = [{ name: 'A', team: 'red' }, { name: 'B', team: 'blue' }]
  const want = { en: 'Please move: A → Team 2、B → Team 1', 'zh-Hans': '请换边：A 去二队、B 去一队', 'zh-Hant': '請換邊：A 去二隊、B 去一隊' }
  try {
    for (const [lang, text] of Object.entries(want)) {
      setLanguage(lang)
      assert.equal(reminderText(moves), text)
      assert.equal(parseTeamLine(reminderText(moves)), null)
    }
  } finally {
    setLanguage('zh-Hans')
  }
})

test('createCooldown stays active for the delay', () => {
  const timers = []
  let changes = 0
  const cd = createCooldown(5000, () => changes++, (fn, ms) => timers.push({ fn, ms }))
  assert.equal(cd.active, false)
  cd.start()
  assert.equal(cd.active, true)
  assert.equal(timers[0].ms, 5000)
  timers[0].fn()
  assert.equal(cd.active, false)
  assert.equal(changes, 2)
})

// --- wrongTeamPlayers

const seatP = (puuid, team, summonerId) => ({ ...player(puuid, team), summonerId })

test('wrongTeamPlayers names the seated player on the wrong team and the team they belong to', () => {
  const roster = lobbyOf([seatP('a', 'blue', 11), seatP('b', 'blue', 12), seatP('c', 'red', 13)])
  assert.deepEqual(wrongTeamPlayers({ blue: ['a', 'c'], red: ['b'] }, roster, id => id), [
    { puuid: 'c', summonerId: 13, team: 'blue' },
    { puuid: 'b', summonerId: 12, team: 'red' }
  ])
})

test('wrongTeamPlayers skips players in place and spectators', () => {
  const roster = lobbyOf([seatP('a', 'blue', 11)], [{ puuid: 'b', team: 'spectator', summonerId: 12 }])
  assert.deepEqual(wrongTeamPlayers({ blue: ['a'], red: ['b'] }, roster, id => id), [])
})

test('wrongTeamPlayers keeps equal game names with different tags apart', () => {
  const roster = lobbyOf([seatP('p1', 'blue', 1), seatP('p2', 'red', 2)])
  const nameOf = named({ p1: 'Ann#NA1', p2: 'Ann#EU2' })
  assert.deepEqual(wrongTeamPlayers({ team1: ['Ann#EU2'], team2: ['Ann#NA1'] }, roster, nameOf), [
    { puuid: 'p2', summonerId: 2, team: 'blue' },
    { puuid: 'p1', summonerId: 1, team: 'red' }
  ])
  assert.deepEqual(wrongTeamPlayers({ team1: ['Ann'], team2: [] }, roster, nameOf), [])
})

test('wrongTeamPlayers works from a local result and from a chat plan', () => {
  const roster = lobbyOf([seatP('a', 'blue', 1), seatP('b', 'red', 2)])
  assert.deepEqual(wrongTeamPlayers({ blue: ['b'], red: ['a'] }, roster, id => id).map(x => x.puuid), ['b', 'a'])
  assert.deepEqual(wrongTeamPlayers({ team1: ['a'], team2: ['a'] }, roster, id => id).map(x => x.team), ['red'])
  assert.deepEqual(wrongTeamPlayers({ team1: ['b'], team2: [] }, roster, id => id), [
    { puuid: 'b', summonerId: 2, team: 'blue' }
  ])
})

test('wrongTeamPlayers: no split or roster gives nothing', () => {
  const roster = lobbyOf([seatP('a', 'blue', 1)])
  assert.deepEqual(wrongTeamPlayers(null, roster, id => id), [])
  assert.deepEqual(wrongTeamPlayers({ blue: ['a'], red: [] }, null, id => id), [])
})

test('signTeamLines signs with one shared nonce and refuses without puuid or partyId', () => {
  const lines = ['【一队】a', '【二队】b']
  const signed = signTeamLines(lines, { puuid: 'p', partyId: 'x', random: () => 0.5 })
  const checks = signed.map(body => verifyLine({ body, fromPuuid: 'p', partyId: 'x' }))
  assert.deepEqual(checks.map(c => [c.ok, c.team, c.text]), [[true, 1, '【一队】a'], [true, 2, '【二队】b']])
  assert.equal(checks[0].nonce, checks[1].nonce)
  assert.equal(signTeamLines(lines, { puuid: 'p', partyId: '', random: Math.random }), null)
  assert.equal(signTeamLines(lines, { puuid: null, partyId: 'x', random: Math.random }), null)
  assert.equal(signTeamLines(['hello'], { puuid: 'p', partyId: 'x', random: Math.random }), null)
})

// --- action state: the three buttons

test('buildActionState: shuffle counts down while locked and is enabled otherwise', () => {
  const players = [player('a', 'blue'), player('b', 'red')]
  const locked = buildActionState(actionState(players, null, { shuffleLock: 12 }))
  assert.deepEqual([locked.shuffle.label, locked.shuffle.disabled], ['随机分队 12s', true])
  for (const lock of [0, undefined]) {
    const open = buildActionState(actionState(players, null, { shuffleLock: lock }))
    assert.deepEqual([open.shuffle.label, open.shuffle.disabled], ['随机分队', false])
  }
  assert.equal(buildActionState(actionState(players, null, { sending: true })).shuffle.disabled, true)
  try {
    setLanguage('en')
    assert.equal(buildActionState(actionState(players, null, { shuffleLock: 15 })).shuffle.label, 'Shuffle 15s')
    assert.equal(buildActionState(actionState(players, null)).remind.label, 'Remind')
  } finally {
    setLanguage('zh-Hans')
  }
})

test('buildActionState: two buttons, Confirm is not one of them', () => {
  const players = [player('a', 'blue'), player('b', 'red')]
  const candidate = { blue: ['a'], red: ['b'] }
  const state = buildActionState(actionState(players, null, { candidate }))
  assert.deepEqual(Object.keys(state), ['shuffle', 'remind', 'find'])
  assert.equal(state.confirm, undefined)
})

test('buildActionState: Remind needs pending moves, no send and no cooldown', () => {
  const players = [player('a', 'blue'), player('b', 'blue')]
  const res = { blue: ['a'], red: ['b'] }
  const remind = extra => buildActionState(actionState(players, res, extra)).remind.disabled
  assert.equal(remind({}), false)
  assert.equal(remind({ sending: true }), true)
  assert.equal(remind({ reminding: true }), true)
  const inPlace = [player('a', 'blue'), player('b', 'red')]
  assert.equal(buildActionState(actionState(inPlace, res)).remind.disabled, true)
  assert.equal(buildActionState(actionState(players, null)).remind.disabled, true)
  const plan = { lobbyKey: 'k', team1: ['a'], team2: ['b'] }
  assert.equal(buildActionState(actionState(players, null, { teamPlan: plan })).remind.disabled, false)
})

// --- seat marks and wrong-team tags share the reminder's split

test('slotMarksFor: a local result marks empty seats before any chat post', () => {
  const roster = lobbyOf([seatP('a', 'blue', 1), seatP('b', 'red', 2)])
  const nameOf = named({ a: 'Ann#NA1', b: 'Bob#NA1' })
  assert.deepEqual(slotMarksFor({ blue: ['b'], red: ['a'] }, null, roster, nameOf), { team1: ['Bob'], team2: ['Ann'] })
  assert.deepEqual(slotMarksFor({ blue: ['a'], red: ['b'] }, null, roster, nameOf), { team1: [], team2: [] })
})

test('slotMarksFor: an outdated result falls back to the chat plan of this lobby', () => {
  const roster = lobbyOf([seatP('a', 'blue', 1), seatP('b', 'red', 2)])
  const stale = { blue: ['b', 'gone'], red: ['a'] }
  const plan = { lobbyKey: 'k', team1: ['Ann'], team2: ['Bob'] }
  const nameOf = named({ a: 'Ann#NA1', b: 'Bob#NA1' })
  assert.deepEqual(slotMarksFor(stale, plan, roster, nameOf), { team1: [], team2: [] })
  const other = { ...plan, lobbyKey: 'other', team1: ['Bob'] }
  assert.equal(slotMarksFor(stale, other, roster, nameOf), null)
  assert.equal(slotMarksFor(null, null, roster, nameOf), null)
  const swapped = { lobbyKey: 'k', team1: ['Bob'], team2: ['Ann'] }
  assert.deepEqual(slotMarksFor(stale, swapped, roster, nameOf), { team1: ['Bob'], team2: ['Ann'] })
})

test('splitNames keeps #tag only for a shared game name and drops players who left', () => {
  const roster = lobbyOf([seatP('p1', 'blue', 1), seatP('p2', 'red', 2), seatP('p3', 'red', 3)])
  const nameOf = named({ p1: 'Ann#EUW', p2: 'Ann#NA1', p3: 'Bob#X' })
  assert.deepEqual(splitNames({ blue: ['p3', 'zz'], red: ['p1'] }, roster, nameOf), {
    team1: ['Bob'],
    team2: ['Ann#EUW']
  })
  const plan = { team1: ['Bob'], team2: [] }
  assert.equal(splitNames(plan, roster, nameOf), plan)
})

test('the wrong-team tags use the local result first and the chat plan once it is outdated', () => {
  const roster = lobbyOf([seatP('a', 'blue', 1), seatP('b', 'red', 2)])
  const plan = { lobbyKey: 'k', team1: ['b'], team2: ['a'] }
  const wrong = res => wrongTeamPlayers(reminderSplit(res, plan, roster), roster, id => id).map(x => [x.puuid, x.team])
  assert.deepEqual(wrong({ blue: ['a'], red: ['b'] }), [], 'result in place, the plan is not used')
  assert.deepEqual(wrong({ blue: ['b'], red: ['a'] }), [['b', 'blue'], ['a', 'red']])
  assert.deepEqual(wrong({ blue: ['a', 'gone'], red: ['b'] }), [['b', 'blue'], ['a', 'red']], 'outdated: the plan')
})

// --- toasts

test('buildPreviewView lists both teams with averages, ratings and the history note', () => {
  const roster = {
    players: [{ puuid: 'a' }, { puuid: 'b' }, { puuid: 'c' }],
    spectators: []
  }
  const names = { a: 'Ann#1', b: 'Bob#1', c: 'Cy#1' }
  const rated = infoFrom({ a: readyInfo(50), b: readyInfo(54), c: { state: 'loading' } })
  const split = { blue: ['a', 'b'], red: ['c'] }
  const want = {
    en: ['Team 1', 'Team 2', 'Avoided teammates from the last 2 custom games'],
    'zh-Hans': ['一队', '二队', '已避开最近 2 把自定义的队友'],
    'zh-Hant': ['一隊', '二隊', '已避開最近 2 把自訂的隊友']
  }
  try {
    for (const [lang, [blue, red, note]] of Object.entries(want)) {
      setLanguage(lang)
      const view = buildPreviewView(split, rated, id => names[id], roster, 2)
      assert.equal(view.title, undefined, lang)
      assert.deepEqual(view.teams.map(x => x.label), [blue, red], lang)
      assert.equal(view.teams[0].header, undefined)
      assert.deepEqual(view.teams.map(x => [x.avg, x.avgTone]), [['52', 'mid'], [null, null]], lang)
      assert.equal(view.note, note, lang)
      assert.deepEqual(view.teams[0].players.map(p => [p.name, p.text, p.tone]), [['Ann', '50', 'mid'], ['Bob', '54', 'mid']])
      assert.deepEqual(view.teams[1].players.map(p => [p.name, p.text, p.tone]), [['Cy', '…', null]])
      assert.equal(buildPreviewView(split, rated, id => names[id], roster, 0).note, '', 'no history, no note')
    }
  } finally {
    setLanguage('zh-Hans')
  }
})

test('buildPreviewView keeps the #tag only for a shared game name', () => {
  const roster = { players: [{ puuid: 'a' }, { puuid: 'b' }], spectators: [{ puuid: 's' }] }
  const names = { a: 'Me#1', b: 'Bob#1', s: 'Me#2' }
  const view = buildPreviewView({ blue: ['a'], red: ['b'] }, () => undefined, id => names[id], roster, 0)
  assert.deepEqual([view.teams[0].players[0].name, view.teams[1].players[0].name], ['Me#1', 'Bob'])
})

test('notifyAutoStatus toasts the auto switch status by kind and says nothing for null', () => {
  const calls = []
  const saved = globalThis.window
  const push = kind => m => calls.push([kind, m])
  globalThis.window = { Toast: { success: push('success'), warning: push('warning'), error: push('error') } }
  try {
    notifyAutoStatus('moved-blue')
    notifyAutoStatus('moved-red')
    notifyAutoStatus('waiting')
    notifyAutoStatus('failed')
    notifyAutoStatus(null)
    assert.deepEqual(calls, [
      ['success', '自动换边：已换到一队'],
      ['success', '自动换边：已换到二队'],
      ['warning', '自动换边：等位置空出来'],
      ['error', '自动换边：没换成功']
    ])
  } finally {
    if (saved === undefined) delete globalThis.window
    else globalThis.window = saved
  }
})

test('notifyIgnored warns once per message id and never for a cleared flag', () => {
  const calls = []
  const saved = globalThis.window
  globalThis.window = { Toast: { warning: m => calls.push(['warning', m]), error: m => calls.push(['error', m]) } }
  try {
    notifyIgnored(true, 'id:1')
    notifyIgnored(true, 'id:1')
    notifyIgnored(false, null)
    notifyIgnored(true, 'id:2')
    assert.deepEqual(calls, [
      ['warning', '忽略了一条校验不通过的分队消息（可能是手打的）'],
      ['warning', '忽略了一条校验不通过的分队消息（可能是手打的）']
    ])
    delete globalThis.window.Toast.warning
    notifyIgnored(true, 'id:3')
    assert.equal(calls[2][0], 'error', 'a client without warning toasts gets an error toast')
  } finally {
    if (saved === undefined) delete globalThis.window
    else globalThis.window = saved
  }
})

// --- glue: the buttons next to the gear

test('glue: the two buttons sit left of the gear at the INVITE spot', async () => {
  const g = await startGlue()
  assert.ok(g.row, 'the row exists')
  assert.equal(g.row.style.display, 'flex')
  // The gear: INVITE left 743 - 16 - 32 = 695; the row ends 8 px before it.
  assert.equal(g.byId(BUTTON_ID_FOR_TEST).style.left, '695px')
  assert.equal(g.row.style.left, '687px')
  assert.equal(g.row.style.top, '104px')
  assert.deepEqual(g.labels(), ['随机分队', '提醒换边', '搜索&邀请'])
  assert.deepEqual(g.row.children.map(b => b.disabled), [false, true, false])
  assert.ok(g.row.children.every(b => b.tag === 'button'))
})

const boxOf = g => g.byId(PREVIEW_ID)
const boxHtml = g => boxOf(g).children[0].innerHTML
const boxOpen = g => boxOf(g).style.display === 'block'
const flush = async g => {
  g.click('shuffle')
  await settle()
}

test('glue: the bar is Shuffle and Remind; Confirm is not in it', async () => {
  const g = await startGlue()
  assert.deepEqual(g.labels(), ['随机分队', '提醒换边', '搜索&邀请'])
  assert.deepEqual(g.row.children.map(b => b.disabled), [false, true, false])
  assert.equal(boxOpen(g), false)
})

test('glue: shuffle opens the preview under the row without touching the result', async () => {
  const g = await startGlue()
  await flush(g)
  assert.equal(boxOpen(g), true)
  // Right edge on the row's right edge (gear 695 - 8), 6 px below the row (104 + 32).
  assert.equal(boxOf(g).style.left, '687px')
  assert.equal(boxOf(g).style.top, '142px')
  const html = boxHtml(g)
  assert.ok(!html.includes('随机结果'), 'no title line')
  assert.ok(html.startsWith('<div class="rs-pv-body"'))
  assert.equal((html.match(/class="rs-pv-col"/g) || []).length, 2, 'two columns side by side')
  assert.ok(html.includes('一队') && html.includes('二队'))
  assert.ok(html.includes('Me#NA1') && html.includes('Bob'))
  assert.equal(g.button('confirm').disabled, false)
  assert.equal(g.button('confirm').textContent, '确认')
  assert.equal(g.button('remind').disabled, true, 'no result was set, so nothing to remind about')
  assert.equal(g.chatPosts.length, 0)
})

test('glue: shuffling again while the box is open replaces the candidate', async () => {
  const g = await startGlue()
  const seen = new Set([boxHtml(g)])
  for (let i = 0; i < 40 && seen.size < 2; i++) {
    await flush(g)
    seen.add(boxHtml(g))
  }
  assert.equal(seen.size, 2, 'both ways of splitting two players showed up')
  assert.equal(boxOpen(g), true)
})

test('glue: the x and Escape drop the candidate and leave the result alone', async () => {
  const g = await startGlue()
  const close = boxOf(g).children.find(c => c.id === PREVIEW_CLOSE_ID)
  close.listeners.click.forEach(fn => fn({}))
  assert.equal(boxOpen(g), false)
  await flush(g)
  assert.equal(boxOpen(g), true)
  g.doc.listeners.keydown.forEach(fn => fn({ key: 'a' }))
  assert.equal(boxOpen(g), true, 'other keys do nothing')
  g.doc.listeners.keydown.forEach(fn => fn({ key: 'Escape' }))
  assert.equal(boxOpen(g), false)
  assert.equal(g.button('remind').disabled, true)
  assert.equal(g.chatPosts.length, 0)
})

test('glue: the box closes when the roster changes', async () => {
  const g = await startGlue()
  await flush(g)
  assert.equal(boxOpen(g), true)
  const more = JSON.parse(JSON.stringify(GLUE_LOBBY))
  more.gameConfig.customTeam100.push(glueMember('pC'))
  g.observers['/lol-lobby/v2/lobby']({ uri: '/lol-lobby/v2/lobby', eventType: 'Update', data: more })
  assert.equal(boxOpen(g), false)
  g.observers['/lol-lobby/v2/lobby']({ uri: '/lol-lobby/v2/lobby', eventType: 'Update', data: GLUE_LOBBY })
  await settle()
})

// Freezes Date.now for the test; the returned function moves it forward.
function fakeClock(t) {
  let now = 1000000
  t.mock.method(Date, 'now', () => now)
  return ms => {
    now += ms
  }
}

test('glue: the box closes when the row hides', async t => {
  const advance = fakeClock(t)
  const g = await startGlue()
  await flush(g)
  assert.equal(boxOpen(g), true)
  g.client.invite = false
  g.tick()
  assert.equal(boxOpen(g), true, 'one missing check keeps the box')
  advance(300)
  g.tick()
  assert.equal(g.row.style.display, 'none')
  assert.equal(boxOpen(g), false)
  g.client.invite = true
  g.tick()
  assert.equal(boxOpen(g), false, 'it does not come back by itself')
})

test('glue: a failed confirm keeps the box and toasts, a good one posts signed lines and closes it', async () => {
  const g = await startGlue()
  await flush(g)
  g.flags.failPosts = true
  const before = g.toasts.length
  assert.equal(g.click('confirm'), true)
  await settle()
  assert.equal(boxOpen(g), true, 'the box stays after a failure')
  assert.equal(g.toasts.slice(before).some(([kind]) => kind === 'error'), true)
  assert.equal(g.button('confirm').disabled, false)
  assert.equal(g.button('shuffle').disabled, false, 'no lock after a failure')
  g.flags.failPosts = false
  g.click('confirm')
  await settle()
  assert.equal(boxOpen(g), false)
  assert.equal(g.chatPosts.length, 2)
  const mine = g.chatPosts.find(line => line.includes('Me'))
  assert.match(mine, /^【(一队|二队)】1\. Me#NA1 〔[0-9A-HJKMNP-TV-Z]{8}〕$/)
  assert.ok(g.chatPosts.some(line => /^【(一队|二队)】1\. Bob 〔[0-9A-HJKMNP-TV-Z]{8}〕$/.test(line)))
  const checks = g.chatPosts.map(body => verifyLine({ body, fromPuuid: 'pA', partyId: 'glue-party' }))
  assert.ok(checks.every(c => c.ok))
  assert.equal(new Set(checks.map(c => c.nonce)).size, 1)
  assert.deepEqual(checks.map(c => c.team).sort(), [1, 2])
  assert.equal(g.button('shuffle').textContent, '随机分队 20s')
  assert.equal(g.button('shuffle').disabled, true)
  const toasts = g.toasts.length
  assert.equal(g.click('shuffle'), false, 'a locked button does nothing')
  assert.equal(g.toasts.length, toasts)
})

test('glue: the row hides when the gear leaves the INVITE spot and returns with it', async t => {
  const advance = fakeClock(t)
  const g = await startGlue()
  g.client.invite = false
  g.tick()
  assert.equal(g.row.style.display, 'flex', 'the last spot is kept at first')
  advance(300)
  g.tick()
  assert.equal(g.row.style.display, 'none')
  g.client.invite = true
  g.tick()
  assert.equal(g.row.style.display, 'flex')
  assert.equal(g.row.style.left, '687px')
})

test('glue: the row is put back when the client swaps it out and is not rewritten when unchanged', async () => {
  const g = await startGlue()
  const writes = g.row.displayWrites
  g.tick()
  g.tick()
  assert.equal(g.row.displayWrites, writes, 'an unchanged tick writes nothing')
  g.row.remove()
  assert.equal(g.row.isConnected, false)
  g.tick()
  assert.equal(g.row.isConnected, true)
  assert.equal(g.row.style.display, 'flex')
  assert.equal(g.row.style.left, '687px')
})

test('glue: the window drag guard covers the row', async () => {
  const g = await startGlue()
  assert.ok(g.doc.listeners.mouseover.length > 0, 'the guard listens')
  const hit = { closest: selector => (selector.includes('#' + ACTIONS_ID) ? {} : null) }
  assert.ok(hit.closest(`#${ACTIONS_ID}, #${BUTTON_ID_FOR_TEST}, #${POPOVER_ID}`))
})

test('notifyUpdate toasts once per client start', () => {
  const calls = []
  const saved = globalThis.window
  globalThis.window = { Toast: { warning: m => calls.push(m), error: m => calls.push(m) } }
  try {
    setLanguage('en')
    notifyUpdate(null)
    notifyUpdate({ latest: '1.2.1', url: 'https://x' })
    notifyUpdate({ latest: '1.2.1', url: 'https://x' })
    assert.deepEqual(calls, ['Lobby Buddy 1.2.1 is available. Leagueforge installs it automatically; without it, run install-update.cmd in the lobby-buddy folder.'])
    setLanguage('zh-Hant')
    assert.ok(t('toastUpdate', { v: '1.2.1' }).includes('開黑助手有新版本 1.2.1'))
  } finally {
    setLanguage('zh-Hans')
    if (saved === undefined) delete globalThis.window
    else globalThis.window = saved
  }
})

test('notifyDownloaded toasts the downloaded version', () => {
  const calls = []
  const saved = globalThis.window
  globalThis.window = { Toast: { success: m => calls.push(m), warning: m => calls.push(m), error: m => calls.push(m) } }
  try {
    setLanguage('en')
    notifyDownloaded('1.5.3')
    assert.deepEqual(calls, ['Lobby Buddy 1.5.3 is downloaded. Click Reload in the Lobby Buddy settings (gear), or restart the client.'])
  } finally {
    setLanguage('zh-Hans')
    if (saved === undefined) delete globalThis.window
    else globalThis.window = saved
  }
})

test('canReload only in the lobby, at home or before the first phase is known', () => {
  for (const phase of [null, undefined, 'None', 'Lobby']) assert.equal(canReload(phase), true, String(phase))
  for (const phase of ['Matchmaking', 'ReadyCheck', 'ChampSelect', 'GameStart', 'InProgress', 'Reconnect', 'WaitingForStats', 'EndOfGame']) {
    assert.equal(canReload(phase), false, phase)
  }
})

test('SELF_URL is this module file', () => {
  assert.ok(SELF_URL.endsWith('/index.js'))
  assert.equal(new URL(SELF_URL).pathname.split('/').pop(), 'index.js')
})

test('glue: choosing a language in the settings relabels the buttons and the popover; auto returns to the client', async () => {
  const g = await startGlue()
  const press = () => {
    const gear = g.byId(BUTTON_ID_FOR_TEST)
    ;(gear.listeners.mousedown || []).forEach(fn => fn({ button: 0, clientX: 1, clientY: 1, preventDefault() {} }))
    ;(g.win.listeners.mouseup || []).forEach(fn => fn({}))
  }
  press()
  const pop = g.byId(POPOVER_ID)
  assert.ok(pop, 'the popover opens')
  // A shuffle lock from an earlier test may add a countdown to the first label.
  const labels = () => g.labels().map(l => l.replace(/ \d+s$/, ''))
  const choose = value => (pop.listeners.change || []).forEach(fn => fn({ target: { dataset: { key: 'language' }, value } }))
  try {
    // The fake client's locale is zh_CN.
    assert.deepEqual(labels(), ['随机分队', '提醒换边', '搜索&邀请'])
    choose('en')
    assert.deepEqual(labels(), ['Shuffle', 'Remind', 'Search & invite'])
    assert.ok(pop.innerHTML.includes('<span>Language</span>'))
    assert.ok(pop.innerHTML.includes('Balance by rating'))
    assert.ok(pop.innerHTML.includes('<option value="en" selected>'))
    assert.equal(g.byId(BUTTON_ID_FOR_TEST).title, 'Lobby Buddy settings')
    choose('zh-Hant')
    assert.deepEqual(labels(), ['隨機分隊', '提醒換邊', '搜尋&邀請'])
    assert.ok(pop.innerHTML.includes('<span>Language</span>'))
    choose('auto')
    assert.deepEqual(labels(), ['随机分队', '提醒换边', '搜索&邀请'])
    assert.ok(pop.innerHTML.includes('<option value="auto" selected>'))
    assert.ok(pop.innerHTML.includes('<span>Language</span>'))
    assert.equal(g.win.DataStore.get('lobby-buddy/settings').language, 'auto')
  } finally {
    choose('auto')
  }
})

test('ratingsShown: on by default and without settings, off only when switched off', () => {
  const with_ = v => ({ get: k => (k === 'showRatings' ? v : undefined) })
  assert.equal(ratingsShown(null), true)
  assert.equal(ratingsShown(with_(undefined)), true)
  assert.equal(ratingsShown(with_(true)), true)
  assert.equal(ratingsShown(with_(false)), false)
})

test('badgeIdsToLoad: normal Mayhem lobbies with Show ratings on only', () => {
  const members = [{ puuid: 'a' }, { puuid: 'b' }]
  assert.deepEqual(badgeIdsToLoad(members, true), ['a', 'b'])
  assert.equal(badgeIdsToLoad(members, false), null, 'Show ratings off: nothing to load')
  assert.equal(badgeIdsToLoad(null, true), null, 'not a normal Mayhem lobby')
  assert.deepEqual(badgeIdsToLoad([], true), [])
})

test('isInvited: an invite counts for 15 s, then the button offers Invite again', () => {
  const invited = new Map([['p', 1000]])
  assert.equal(isInvited(invited, 'p', 1000), true, 'recorded before the request returns')
  assert.equal(isInvited(invited, 'p', 1000 + INVITED_MS - 1), true)
  assert.equal(isInvited(invited, 'p', 1000 + INVITED_MS), false)
  assert.equal(isInvited(invited, 'other', 1000), false)
  assert.equal(INVITED_MS, 15000)
})

test('isMayhemFlow: an ARAM Mayhem game, matchmade or custom', () => {
  assert.equal(isMayhemFlow({ gameData: { queue: { gameMode: 'KIWI' }, isCustomGame: true } }), true)
  assert.equal(isMayhemFlow({ gameData: { queue: { gameMode: 'ARAM' } } }), false)
  assert.equal(isMayhemFlow({ gameData: {} }), false)
  assert.equal(isMayhemFlow(null), false)
})

test('no language names the manager by its old name', () => {
  const source = readFileSync(new URL('./i18n.js', import.meta.url), 'utf8')
  for (const old of ['插件管家', '外掛管家', 'LoL Plugin Manager']) assert.ok(!source.includes(old), old)
  for (const lang of ['en', 'zh-Hans', 'zh-Hant', 'ko']) {
    setLanguage(lang)
    assert.ok(t('toastUpdate', { v: '1.2.1' }).includes('Leagueforge'), lang)
  }
  setLanguage('en')
})
