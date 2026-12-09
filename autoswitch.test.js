import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseTeamLine,
  planFrom,
  teamPostOf,
  newestTeamLineIgnored,
  assignmentFrom,
  nextMove,
  shouldAttempt,
  ATTEMPT_GAP_MS,
  createAutoSwitch
} from './autoswitch.js'
import { signLine } from './post-code.js'

test('parseTeamLine reads both line formats', () => {
  assert.deepEqual(parseTeamLine('【蓝队】A、B、C'), { team: 'blue', names: ['A', 'B', 'C'] })
  assert.deepEqual(parseTeamLine('【红队 平均57】A、B'), { team: 'red', names: ['A', 'B'] })
})

test('parseTeamLine rejects other lines and trims names', () => {
  assert.equal(parseTeamLine('hello'), null)
  assert.equal(parseTeamLine('【绿队】A'), null)
  assert.deepEqual(parseTeamLine('【蓝队】 A B 、 C#NA1 、、'), { team: 'blue', names: ['A B', 'C#NA1'] })
  assert.deepEqual(parseTeamLine('【蓝队】'), { team: 'blue', names: [] })
})

const T0 = Date.parse('2026-12-09T10:00:00Z')
const iso = ms => new Date(ms).toISOString()
// A chat message as the chat server delivers it: team lines carry the plugin's
// code (made for the sender, the lobby 'party' and one send's nonce).
function signed(text, { from = 'sender', nonce = 'AAA', party = 'party' } = {}) {
  const line = parseTeamLine(text)
  if (!line) return text
  return signLine({ text, puuid: from, partyId: party, nonce, team: line.team === 'blue' ? 1 : 2 })
}
const msg = (id, body, ms, opts = {}) => ({
  id,
  body: opts.raw ? body : signed(body, opts),
  fromPuuid: opts.from || 'sender',
  timestamp: iso(ms)
})
const PARTY = 'party'

test('assignmentFrom ignores messages before since', () => {
  const messages = [msg(1, '【蓝队】Me、B', T0 - 1000)]
  assert.equal(assignmentFrom(messages, ['Me'], T0, PARTY), null)
  assert.equal(assignmentFrom(messages, ['Me'], T0 - 2000, PARTY), 'blue')
})

test('assignmentFrom takes the latest team line with me', () => {
  const messages = [
    msg(2, '【红队】Me、B', T0 + 2000),
    msg(1, '【蓝队】Me、B', T0 + 1000)
  ]
  assert.equal(assignmentFrom(messages, ['Me'], T0, PARTY), 'red')
})

test('assignmentFrom matches names exactly', () => {
  const lines = (...names) => [msg(1, `【红队】${names.join('、')}`, T0 + 1)]
  assert.equal(assignmentFrom(lines('Name2'), ['Name'], T0, PARTY), null)
  assert.equal(assignmentFrom(lines('Other#NA1'), ['Name', 'Name#NA1'], T0, PARTY), null)
  assert.equal(assignmentFrom(lines('Name#NA1'), ['Name', 'Name#NA1'], T0, PARTY), 'red')
  assert.equal(assignmentFrom(lines('Name'), ['Name'], T0, PARTY), 'red')
  assert.equal(assignmentFrom([msg(1, 'chat Name', T0 + 1)], ['Name'], T0, PARTY), null)
})

test('assignmentFrom does not take a line for another tag of the same gameName', () => {
  const line = [msg(1, '【红队】Me#NA1、Bob', T0 + 1)]
  assert.equal(assignmentFrom(line, ['Me', 'Me#EUW'], T0, PARTY), null)
  assert.equal(assignmentFrom(line, ['Me', 'Me#NA1'], T0, PARTY), 'red')
})

const counts = (blue, red, spectators = 0) => ({ blue, red, spectators })

test('nextMove', () => {
  const base = { teamSize: 5, spectatorSeats: 4 }
  assert.equal(nextMove({ ...base, spot: 'red', target: 'red', counts: counts(5, 5) }), null)
  assert.equal(nextMove({ ...base, spot: 'blue', target: 'red', counts: counts(5, 4) }), 'TEAM2')
  assert.equal(nextMove({ ...base, spot: 'red', target: 'blue', counts: counts(4, 5) }), 'TEAM1')
  assert.equal(nextMove({ ...base, spot: 'blue', target: 'red', counts: counts(5, 5) }), 'SPECTATOR')
  assert.equal(nextMove({ ...base, spot: 'spectator', target: 'red', counts: counts(5, 5, 1) }), 'wait')
  assert.equal(nextMove({ ...base, spot: 'blue', target: 'red', counts: counts(5, 5, 4) }), 'wait')
  assert.equal(nextMove({ ...base, spot: 'spectator', target: 'blue', counts: counts(3, 5, 1) }), 'TEAM1')
})

test('shouldAttempt keeps 1.5 s between attempts', () => {
  assert.equal(ATTEMPT_GAP_MS, 1500)
  assert.equal(shouldAttempt(1000, 2000), false)
  assert.equal(shouldAttempt(1000, 2600), true)
  assert.equal(shouldAttempt(null, 5), true)
})

// --- glue with fakes ---

function rosterOf({ key = 'party', blue = ['me'], red = [], spec = [], bots = { blue: 0, red: 0 } } = {}) {
  const p = (id, team) => ({ puuid: id, team })
  return {
    lobbyKey: key,
    players: [...blue.map(i => p(i, 'blue')), ...red.map(i => p(i, 'red'))],
    spectators: spec.map(i => p(i, 'spectator')),
    bots,
    teamSize: 5
  }
}
const lobbyOf = (spectatorSeats = 4) => ({ gameConfig: { maxLobbySpectatorCount: spectatorSeats } })
const ids = (n, prefix) => Array.from({ length: n }, (_, i) => `${prefix}${i}`)

// Timers driven by the test clock: advanceTo(t) moves the clock and runs every
// timer due by then, awaiting what its callback returns.
function fakeTimers(clock) {
  const pending = new Map()
  let nextId = 1
  return {
    pending,
    setTimer(fn, ms) {
      const id = nextId++
      pending.set(id, { fn, at: clock.t + ms })
      return id
    },
    clearTimer(id) {
      pending.delete(id)
    },
    async advanceTo(t) {
      clock.t = t
      const due = [...pending].filter(([, timer]) => timer.at <= t).sort((a, b) => a[1].at - b[1].at)
      for (const [id, timer] of due) {
        if (!pending.has(id)) continue
        pending.delete(id)
        await timer.fn()
      }
    }
  }
}

// failClock: { on } makes now() throw while on is true.
function harness({ messages = [], postResult, failClock } = {}) {
  const clock = { t: T0 }
  const timers = fakeTimers(clock)
  const posts = []
  const statuses = []
  const state = { messages }
  const fetchFn = async (url, init) => {
    const method = (init && init.method) || 'GET'
    if (method === 'POST') {
      posts.push(url)
      return postResult ? postResult() : { ok: true, status: 204, text: async () => '' }
    }
    const json = body => ({ ok: true, status: 200, json: async () => body })
    if (url === '/lol-summoner/v1/current-summoner') return json({ puuid: 'me', gameName: 'Me', tagLine: 'NA1' })
    if (url === '/lol-chat/v1/conversations') return json([{ id: 'c1', type: 'customGame' }, { id: 'x', type: 'club' }])
    if (url === '/lol-chat/v1/conversations/c1/messages') return json(state.messages)
    throw new Error('unexpected ' + url)
  }
  const now = () => {
    if (failClock && failClock.on) throw new Error('clock failed')
    return clock.t
  }
  const auto = createAutoSwitch({
    fetchFn,
    now,
    onStatus: s => statuses.push(s),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer
  })
  const chat = uri => auto.onChatEvent({ uri, eventType: 'Create' })
  return { auto, clock, timers, posts, statuses, state, chat }
}
const CHAT = '/lol-chat/v1/conversations/c1/messages/42'
const TEAM1 = '/lol-lobby/v2/lobby/team/TEAM1'
const TEAM2 = '/lol-lobby/v2/lobby/team/TEAM2'
const SPECTATOR = '/lol-lobby/v2/lobby/team/SPECTATOR'

test('a red line for me posts one TEAM2 move and reports it after the lobby confirms', async () => {
  const h = harness()
  h.auto.setEnabled(true)
  await h.auto.onLobby(rosterOf({ blue: ['me', 'b1'], red: ids(3, 'r') }), lobbyOf())
  h.clock.t = T0 + 5000
  h.state.messages = [msg(1, '【红队】Me、x', T0 + 4000)]
  await h.chat(CHAT)
  assert.deepEqual(h.posts, ['/lol-lobby/v2/lobby/team/TEAM2'])
  h.clock.t = T0 + 8000
  await h.auto.onLobby(rosterOf({ blue: ['b1'], red: ['me', ...ids(3, 'r')] }), lobbyOf())
  assert.equal(h.auto.status(), 'moved-red')
  assert.equal(h.statuses.at(-1), 'moved-red')
  assert.deepEqual(h.posts.length, 1)
})

test('a full side answers TEAM_SIZE_LIMIT and sets waiting', async () => {
  const h = harness({
    postResult: () => ({ ok: false, status: 400, text: async () => '{"message":"TEAM_SIZE_LIMIT"}' })
  })
  h.auto.setEnabled(true)
  await h.auto.onLobby(rosterOf({ blue: ['me'], red: ids(4, 'r') }), lobbyOf())
  h.clock.t = T0 + 5000
  h.state.messages = [msg(1, '【红队】Me', T0 + 4000)]
  await h.chat(CHAT)
  assert.equal(h.posts.length, 1)
  assert.equal(h.auto.status(), 'waiting')
})

test('other post errors set failed', async () => {
  const h = harness({ postResult: () => ({ ok: false, status: 500, text: async () => 'boom' }) })
  h.auto.setEnabled(true)
  await h.auto.onLobby(rosterOf({ blue: ['me'], red: ids(2, 'r') }), lobbyOf())
  h.clock.t = T0 + 5000
  h.state.messages = [msg(1, '【红队】Me', T0 + 4000)]
  await h.chat(CHAT)
  assert.equal(h.auto.status(), 'failed')
})

test('a full target sends the player to spectators, then to the team when a seat frees', async () => {
  const h = harness()
  h.auto.setEnabled(true)
  const full = rosterOf({ blue: ['me'], red: ids(5, 'r') })
  await h.auto.onLobby(full, lobbyOf())
  h.clock.t = T0 + 5000
  h.state.messages = [msg(1, '【红队】Me', T0 + 4000)]
  await h.chat(CHAT)
  assert.deepEqual(h.posts, ['/lol-lobby/v2/lobby/team/SPECTATOR'])
  h.clock.t = T0 + 7000
  await h.auto.onLobby(rosterOf({ blue: [], red: ids(5, 'r'), spec: ['me'] }), lobbyOf())
  assert.equal(h.auto.status(), 'waiting')
  assert.equal(h.posts.length, 1)
  h.clock.t = T0 + 9000
  await h.auto.onLobby(rosterOf({ blue: [], red: ids(4, 'r'), spec: ['me'] }), lobbyOf())
  assert.deepEqual(h.posts.at(-1), '/lol-lobby/v2/lobby/team/TEAM2')
})

test('bots count toward a side', async () => {
  const h = harness()
  h.auto.setEnabled(true)
  await h.auto.onLobby(rosterOf({ blue: ['me'], red: ids(3, 'r'), bots: { blue: 0, red: 2 } }), lobbyOf())
  h.clock.t = T0 + 5000
  h.state.messages = [msg(1, '【红队】Me', T0 + 4000)]
  await h.chat(CHAT)
  assert.deepEqual(h.posts, ['/lol-lobby/v2/lobby/team/SPECTATOR'])
})

test('two lobby updates within 1.5 s make one POST', async () => {
  const h = harness({ postResult: () => ({ ok: false, status: 500, text: async () => '' }) })
  h.auto.setEnabled(true)
  const r = rosterOf({ blue: ['me'], red: ids(2, 'r') })
  await h.auto.onLobby(r, lobbyOf())
  h.clock.t = T0 + 5000
  h.state.messages = [msg(1, '【红队】Me', T0 + 4000)]
  await h.chat(CHAT)
  h.clock.t = T0 + 5500
  await h.auto.onLobby(r, lobbyOf())
  assert.equal(h.posts.length, 1)
  h.clock.t = T0 + 6600
  await h.auto.onLobby(r, lobbyOf())
  assert.equal(h.posts.length, 2)
})

test('switch off sends nothing and clears the status', async () => {
  const h = harness()
  await h.auto.onLobby(rosterOf({ blue: ['me'], red: ids(2, 'r') }), lobbyOf())
  h.clock.t = T0 + 5000
  h.state.messages = [msg(1, '【红队】Me', T0 + 4000)]
  await h.chat(CHAT)
  assert.equal(h.posts.length, 0)
  h.auto.setEnabled(true)
  h.clock.t = T0 + 6000
  h.state.messages = [msg(2, '【红队】Me', T0 + 6000 + 1)]
  h.clock.t = T0 + 7000
  await h.chat(CHAT)
  assert.equal(h.posts.length, 1)
  h.auto.setEnabled(false)
  assert.equal(h.auto.status(), null)
  h.clock.t = T0 + 20000
  await h.auto.onLobby(rosterOf({ blue: ['me'], red: ids(2, 'r') }), lobbyOf())
  assert.equal(h.posts.length, 1)
})

test('messages from before the switch was turned on or the lobby was entered are ignored', async () => {
  const h = harness({ messages: [msg(1, '【红队】Me', T0 - 10000)] })
  h.auto.setEnabled(true)
  await h.auto.onLobby(rosterOf({ blue: ['me'], red: ids(2, 'r') }), lobbyOf())
  h.clock.t = T0 + 1000
  await h.chat(CHAT)
  assert.equal(h.posts.length, 0)
})

test('other uris are ignored and a lobby change clears the target', async () => {
  const h = harness()
  h.auto.setEnabled(true)
  await h.auto.onLobby(rosterOf({ blue: ['me'], red: ids(2, 'r') }), lobbyOf())
  h.clock.t = T0 + 5000
  h.state.messages = [msg(1, '【红队】Me', T0 + 4000)]
  await h.chat('/lol-chat/v1/conversations/other/messages/1')
  await h.chat('/lol-chat/v1/conversations/c1')
  assert.equal(h.posts.length, 0)
  await h.chat(CHAT)
  assert.equal(h.posts.length, 1)
  h.clock.t = T0 + 10000
  await h.auto.onLobby(rosterOf({ key: 'party2', blue: ['me'], red: ids(2, 'r') }), lobbyOf())
  assert.equal(h.auto.status(), null)
  assert.equal(h.posts.length, 1)
})

// --- races with manually resolved fetches ---

function deferred() {
  let resolve
  const promise = new Promise(r => (resolve = r))
  return { promise, resolve }
}
const tick = () => new Promise(r => setTimeout(r, 0))
const jsonRes = body => ({ ok: true, status: 200, json: async () => body })

function raceHarness({ onPost, onMessages, onConversations } = {}) {
  const clock = { t: T0 }
  const timers = fakeTimers(clock)
  const posts = []
  const state = { messages: [] }
  const fetchFn = async (url, init) => {
    if (init && init.method === 'POST') {
      posts.push(url)
      return onPost ? onPost(url) : { ok: true, status: 204, text: async () => '' }
    }
    if (url === '/lol-summoner/v1/current-summoner') return jsonRes({ puuid: 'me', gameName: 'Me', tagLine: 'NA1' })
    if (url === '/lol-chat/v1/conversations') {
      return onConversations ? onConversations() : jsonRes([{ id: 'c1', type: 'customGame' }])
    }
    if (url.endsWith('/messages')) return onMessages ? onMessages(url) : jsonRes(state.messages)
    throw new Error('unexpected ' + url)
  }
  const auto = createAutoSwitch({
    fetchFn,
    now: () => clock.t,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer
  })
  return { auto, clock, timers, posts, state }
}

test('a lobby update that arrives during the POST still confirms the move', async () => {
  const gate = deferred()
  const h = raceHarness({ onPost: async () => (await gate.promise, { ok: true, status: 204 }) })
  h.auto.setEnabled(true)
  await h.auto.onLobby(rosterOf({ blue: ['me'], red: ['r1'] }), lobbyOf())
  h.clock.t = T0 + 5000
  h.state.messages = [msg(1, '【红队】Me', T0 + 4000)]
  const chat = h.auto.onChatEvent({ uri: CHAT })
  await tick()
  h.clock.t = T0 + 5100
  await h.auto.onLobby(rosterOf({ blue: [], red: ['r1', 'me'] }), lobbyOf())
  gate.resolve()
  await chat
  assert.equal(h.auto.status(), 'moved-red')
})

test('a failed note clears after a later success and after a manual move', async () => {
  let ok = false
  const h = raceHarness({
    onPost: async () => (ok ? { ok: true, status: 204 } : { ok: false, status: 500, text: async () => '' })
  })
  h.auto.setEnabled(true)
  await h.auto.onLobby(rosterOf({ blue: ['me'], red: ['r1'] }), lobbyOf())
  h.clock.t = T0 + 5000
  h.state.messages = [msg(1, '【红队】Me', T0 + 4000)]
  await h.auto.onChatEvent({ uri: CHAT })
  assert.equal(h.auto.status(), 'failed')
  h.clock.t = T0 + 7000
  ok = true
  await h.auto.onLobby(rosterOf({ blue: ['me'], red: ['r1'] }), lobbyOf())
  assert.equal(h.auto.status(), 'moved-red')

  const m = raceHarness({ onPost: async () => ({ ok: false, status: 500, text: async () => '' }) })
  m.auto.setEnabled(true)
  await m.auto.onLobby(rosterOf({ blue: ['me'], red: ['r1'] }), lobbyOf())
  m.clock.t = T0 + 5000
  m.state.messages = [msg(1, '【红队】Me', T0 + 4000)]
  await m.auto.onChatEvent({ uri: CHAT })
  assert.equal(m.auto.status(), 'failed')
  m.clock.t = T0 + 7000
  await m.auto.onLobby(rosterOf({ blue: [], red: ['r1', 'me'] }), lobbyOf())
  assert.equal(m.auto.status(), null)
})

test('out-of-order chat reads do not flip the target back', async () => {
  const old = [msg(1, '【蓝队】Me', T0 + 1000), msg(2, '【红队】x', T0 + 1001)]
  const second = [msg(3, '【蓝队】y', T0 + 9000)]
  const third = [...second, msg(4, '【红队】Me', T0 + 9001)]
  const gates = [deferred(), deferred()]
  let n = 0
  const h = raceHarness({
    onMessages: async () => {
      const i = n++
      if (i === 0) return jsonRes(old)
      await gates[i - 1].promise
      return jsonRes(i === 1 ? [...old, ...second] : [...old, ...third])
    }
  })
  h.auto.setEnabled(true)
  await h.auto.onLobby(rosterOf({ blue: [], red: ['me'] }), lobbyOf())
  h.clock.t = T0 + 2000
  await h.auto.onChatEvent({ uri: CHAT })
  h.clock.t = T0 + 2500
  await h.auto.onLobby(rosterOf({ blue: ['me'], red: [] }), lobbyOf())
  h.clock.t = T0 + 10000
  const a = h.auto.onChatEvent({ uri: CHAT })
  const b = h.auto.onChatEvent({ uri: CHAT })
  await tick()
  gates[1].resolve()
  await b
  gates[0].resolve()
  await a
  h.clock.t = T0 + 12000
  await h.auto.onLobby(rosterOf({ blue: [], red: ['me'] }), lobbyOf())
  assert.deepEqual(h.posts, ['/lol-lobby/v2/lobby/team/TEAM1', '/lol-lobby/v2/lobby/team/TEAM2'])
})

test('a read finishing after the switch was turned off and on is discarded', async () => {
  const gate = deferred()
  let gated = true
  const h = raceHarness({
    onMessages: async () => {
      if (gated) await gate.promise
      return jsonRes([msg(1, '【红队】Me', T0 + 4000)])
    }
  })
  h.auto.setEnabled(true)
  await h.auto.onLobby(rosterOf({ blue: ['me'], red: [] }), lobbyOf())
  h.clock.t = T0 + 5000
  const p = h.auto.onChatEvent({ uri: CHAT })
  await tick()
  h.auto.setEnabled(false)
  gated = false
  gate.resolve()
  await p
  h.clock.t = T0 + 60000
  h.auto.setEnabled(true)
  await h.auto.onLobby(rosterOf({ blue: ['me'], red: [] }), lobbyOf())
  assert.deepEqual(h.posts, [])
})

test('a conversation lookup that crosses a lobby change is not cached', async () => {
  const gate = deferred()
  let first = true
  const h = raceHarness({
    onConversations: async () => {
      if (first) {
        first = false
        await gate.promise
        return jsonRes([{ id: 'old', type: 'customGame' }])
      }
      return jsonRes([{ id: 'c1', type: 'customGame' }])
    }
  })
  h.auto.setEnabled(true)
  await h.auto.onLobby(rosterOf({ key: 'A', blue: ['me'], red: [] }), lobbyOf())
  const p = h.auto.onChatEvent({ uri: '/lol-chat/v1/conversations/old/messages/1' })
  await tick()
  await h.auto.onLobby(rosterOf({ key: 'B', blue: ['me'], red: [] }), lobbyOf())
  gate.resolve()
  await p
  h.clock.t = T0 + 5000
  h.state.messages = [msg(1, '【红队】Me', T0 + 4000, { party: 'B' })]
  await h.auto.onChatEvent({ uri: CHAT })
  assert.deepEqual(h.posts, ['/lol-lobby/v2/lobby/team/TEAM2'])
})

test('a POST finishing after a lobby change leaves no note', async () => {
  const gate = deferred()
  const h = raceHarness({
    onPost: async () => (await gate.promise, { ok: false, status: 500, text: async () => '' })
  })
  h.auto.setEnabled(true)
  await h.auto.onLobby(rosterOf({ key: 'A', blue: ['me'] }), lobbyOf())
  h.clock.t = T0 + 5000
  h.state.messages = [msg(1, '【红队】Me', T0 + 4000)]
  const p = h.auto.onChatEvent({ uri: CHAT })
  await tick()
  await h.auto.onLobby(rosterOf({ key: 'B', blue: ['me'] }), lobbyOf())
  gate.resolve()
  await p
  assert.equal(h.auto.status(), null)
})

// --- deferred retry, arrival, encoded uris, closed spectator seats ---

// 5v5: me on red, sent to blue; blue frees a seat 300 ms after my spectator move.
async function fullSwap(h) {
  h.auto.setEnabled(true)
  await h.auto.onLobby(rosterOf({ blue: ['y', ...ids(4, 'b')], red: ['me', ...ids(4, 'r')] }), lobbyOf())
  h.clock.t = T0 + 10000
  h.state.messages = [msg(1, '【蓝队】Me、b0、b1、b2、b3', T0 + 9000)]
  await h.chat(CHAT)
  assert.deepEqual(h.posts, [SPECTATOR])
  h.clock.t = T0 + 10150
  await h.auto.onLobby(rosterOf({ blue: ['y', ...ids(4, 'b')], red: ids(4, 'r'), spec: ['me'] }), lobbyOf())
  assert.equal(h.auto.status(), 'waiting')
  h.clock.t = T0 + 10300
  await h.auto.onLobby(rosterOf({ blue: ids(4, 'b'), red: ['y', ...ids(4, 'r')], spec: ['me'] }), lobbyOf())
  assert.deepEqual(h.posts, [SPECTATOR])
}

test('a seat that frees inside the gap is taken once the gap has passed', async () => {
  const h = harness()
  await fullSwap(h)
  await h.timers.advanceTo(T0 + 11499)
  assert.deepEqual(h.posts, [SPECTATOR])
  await h.timers.advanceTo(T0 + 11500)
  assert.deepEqual(h.posts, [SPECTATOR, TEAM1])
  assert.equal(h.auto.status(), 'moved-blue')
  assert.equal(h.timers.pending.size, 0)
})

test('blocked updates keep a single retry timer', async () => {
  const h = harness()
  await fullSwap(h)
  h.clock.t = T0 + 10600
  await h.auto.onLobby(rosterOf({ blue: ids(4, 'b'), red: ['y', ...ids(4, 'r')], spec: ['me'] }), lobbyOf())
  assert.equal(h.timers.pending.size, 1)
  await h.timers.advanceTo(T0 + 11500)
  assert.deepEqual(h.posts, [SPECTATOR, TEAM1])
})

test('a pending retry is dropped when the switch is turned off or the lobby changes', async () => {
  const off = harness()
  await fullSwap(off)
  assert.equal(off.timers.pending.size, 1)
  off.auto.setEnabled(false)
  assert.equal(off.timers.pending.size, 0)
  await off.timers.advanceTo(T0 + 20000)
  assert.deepEqual(off.posts, [SPECTATOR])

  const moved = harness()
  await fullSwap(moved)
  moved.clock.t = T0 + 10400
  await moved.auto.onLobby(rosterOf({ key: 'other', blue: ids(4, 'b'), red: ids(4, 'r'), spec: ['me'] }), lobbyOf())
  assert.equal(moved.timers.pending.size, 0)
  await moved.timers.advanceTo(T0 + 20000)
  assert.deepEqual(moved.posts, [SPECTATOR])
})

test('a retry that throws is caught and logged', async () => {
  const broken = { on: false }
  const h = harness({ failClock: broken })
  await fullSwap(h)
  const warn = mock.method(console, 'warn', () => {})
  try {
    broken.on = true
    await h.timers.advanceTo(T0 + 11500)
    assert.equal(warn.mock.callCount(), 1)
    assert.match(String(warn.mock.calls[0].arguments[0]), /^\[lobby-buddy\] auto switch retry failed/)
  } finally {
    warn.mock.restore()
  }
  assert.deepEqual(h.posts, [SPECTATOR])
})

test('after arriving the player\'s own move back is left alone until a new line', async () => {
  const h = harness()
  h.auto.setEnabled(true)
  await h.auto.onLobby(rosterOf({ blue: ['me', 'b1'], red: ['r1'] }), lobbyOf())
  h.clock.t = T0 + 10000
  h.state.messages = [msg(1, '【红队】Me、r1', T0 + 9000)]
  await h.chat(CHAT)
  h.clock.t = T0 + 11000
  await h.auto.onLobby(rosterOf({ blue: ['b1'], red: ['me', 'r1'] }), lobbyOf())
  assert.equal(h.auto.status(), 'moved-red')
  // Minutes later (or after a game in the same lobby) the player clicks back to blue.
  h.clock.t = T0 + 300000
  await h.auto.onLobby(rosterOf({ blue: ['me', 'b1'], red: ['r1'] }), lobbyOf())
  assert.deepEqual(h.posts, [TEAM2])
  assert.equal(h.auto.status(), 'moved-red')
  // Other chat re-reads the same old line: still left alone.
  h.state.messages = [...h.state.messages, msg(2, 'gg', T0 + 300500)]
  h.clock.t = T0 + 301000
  await h.chat(CHAT)
  await h.timers.advanceTo(T0 + 310000)
  assert.deepEqual(h.posts, [TEAM2])
  // A newly posted line arms it again, even for the same side.
  h.state.messages = [...h.state.messages, msg(3, '【红队】Me、r1', T0 + 302000)]
  h.clock.t = T0 + 312000
  await h.chat(CHAT)
  assert.deepEqual(h.posts, [TEAM2, TEAM2])
})

test('a percent-encoded chat uri still matches the lobby conversation', async () => {
  const id = 'c1@sec.pvp.net'
  const h = raceHarness({ onConversations: () => jsonRes([{ id, type: 'customGame' }]) })
  h.auto.setEnabled(true)
  await h.auto.onLobby(rosterOf({ blue: ['me'], red: ['r1'] }), lobbyOf())
  h.clock.t = T0 + 5000
  h.state.messages = [msg(1, '【红队】Me', T0 + 4000)]
  await h.auto.onChatEvent({ uri: '/lol-chat/v1/conversations/c2%40sec.pvp.net/messages/1' })
  await h.auto.onChatEvent({ uri: '/lol-chat/v1/conversations/%E0%A4%A/messages/1' })
  assert.deepEqual(h.posts, [])
  await h.auto.onChatEvent({ uri: '/lol-chat/v1/conversations/c1%40sec.pvp.net/messages/42' })
  assert.deepEqual(h.posts, [TEAM2])
})

test('a lobby that allows no spectators waits for a seat instead of failing', async () => {
  const h = harness()
  h.auto.setEnabled(true)
  const closed = { gameConfig: { maxLobbySpectatorCount: 4, spectatorPolicy: 'NotAllowed' } }
  await h.auto.onLobby(rosterOf({ blue: ['me'], red: ids(5, 'r') }), closed)
  h.clock.t = T0 + 5000
  h.state.messages = [msg(1, '【红队】Me', T0 + 4000)]
  await h.chat(CHAT)
  assert.deepEqual(h.posts, [])
  assert.equal(h.auto.status(), 'waiting')
  h.clock.t = T0 + 9000
  await h.auto.onLobby(rosterOf({ blue: ['me'], red: ids(4, 'r') }), closed)
  assert.deepEqual(h.posts, [TEAM2])
})

test('parseTeamLine reads the English and Traditional Chinese formats', () => {
  assert.deepEqual(parseTeamLine('[Blue avg 53] A、B、C'), { team: 'blue', names: ['A', 'B', 'C'] })
  assert.deepEqual(parseTeamLine('[Red] A、B'), { team: 'red', names: ['A', 'B'] })
  assert.deepEqual(parseTeamLine('【藍隊 平均53】A、B、C'), { team: 'blue', names: ['A', 'B', 'C'] })
  assert.deepEqual(parseTeamLine('【紅隊】A、B'), { team: 'red', names: ['A', 'B'] })
  assert.deepEqual(parseTeamLine('【一队 均分53】A、B、C'), { team: 'blue', names: ['A', 'B', 'C'] })
  assert.deepEqual(parseTeamLine('【二队】A、B'), { team: 'red', names: ['A', 'B'] })
  assert.deepEqual(parseTeamLine('【一隊 均分53】A、B'), { team: 'blue', names: ['A', 'B'] })
  assert.deepEqual(parseTeamLine('【二隊】A'), { team: 'red', names: ['A'] })
  assert.equal(parseTeamLine('请换边：A 去二队、B 去一队'), null)
  assert.equal(parseTeamLine('請換邊：A 去二隊'), null)
  assert.equal(parseTeamLine('[Green] A'), null)
  assert.equal(parseTeamLine('[blue] A'), null)
})

test('every language of one team line parses to the same result', () => {
  const lines = ['【蓝队 平均53】Ann、Bob#NA1', '【藍隊 平均53】Ann、Bob#NA1', '[Blue avg 53] Ann、Bob#NA1']
  const parsed = lines.map(parseTeamLine)
  assert.deepEqual(parsed[0], { team: 'blue', names: ['Ann', 'Bob#NA1'] })
  assert.deepEqual(parsed[1], parsed[0])
  assert.deepEqual(parsed[2], parsed[0])
})

test('a reader finds its team in a line of another language', () => {
  const messages = [msg(1, '[Red avg 50] Me、B', T0 + 1000), msg(2, '【蓝队】C、D', T0 + 2000)]
  assert.equal(assignmentFrom(messages, ['Me'], T0, PARTY), 'red')
  assert.equal(assignmentFrom([msg(3, '【蓝队 平均50】Me、B', T0 + 1000)], ['Me'], T0, PARTY), 'blue')
  assert.equal(assignmentFrom([msg(4, '【紅隊】Me', T0 + 1000)], ['Me'], T0, PARTY), 'red')
})

test('planFrom takes the newest team post and its other side from the same send', () => {
  const lines = [
    msg(1, '【蓝队】Old1、Old2', T0 - 600000),
    msg(2, '【队伍1 平均50】A、B', T0),
    msg(3, '【队伍2 平均51】C、D', T0 + 100)
  ]
  assert.deepEqual(planFrom(lines, PARTY), { team1: ['A', 'B'], team2: ['C', 'D'] })
  assert.deepEqual(planFrom([msg(1, 'hello', T0)], PARTY), null)
  // A line of the other side from another send is not part of the newest plan.
  assert.deepEqual(planFrom([lines[0], msg(4, '[Team 2] X', T0, { nonce: 'BBB' })], PARTY), { team1: [], team2: ['X'] })
})

test('every language and the old forms of a team line parse to the same plan', () => {
  const forms = [
    ['【队伍1 平均53】Ann、Bob#NA1', '【队伍2】Cy'],
    ['【隊伍1 平均53】Ann、Bob#NA1', '【隊伍2】Cy'],
    ['[Team 1 avg 53] Ann、Bob#NA1', '[Team 2] Cy'],
    ['【蓝队 平均53】Ann、Bob#NA1', '【红队】Cy'],
    ['【藍隊】Ann、Bob#NA1', '【紅隊】Cy'],
    ['[Blue avg 53] Ann、Bob#NA1', '[Red] Cy'],
    ['【一队 均分53】Ann、Bob#NA1', '【二队】Cy'],
    ['【一隊 均分53】Ann、Bob#NA1', '【二隊】Cy']
  ]
  for (const [one, two] of forms) {
    assert.deepEqual(planFrom([msg(1, one, T0), msg(2, two, T0 + 1)], PARTY), { team1: ['Ann', 'Bob#NA1'], team2: ['Cy'] }, one)
  }
})

test('the plan is read with auto switch off, kept per lobby and cleared on a lobby change', async () => {
  const plans = []
  const state = { messages: [msg(1, '【队伍1】Me、B', T0 + 1), msg(2, '【队伍2】C', T0 + 2)] }
  const fetchFn = async url => {
    const json = body => ({ ok: true, status: 200, json: async () => body })
    if (url === '/lol-summoner/v1/current-summoner') return json({ puuid: 'me', gameName: 'Me', tagLine: 'NA1' })
    if (url === '/lol-chat/v1/conversations') return json([{ id: 'c1', type: 'customGame' }])
    if (url === '/lol-chat/v1/conversations/c1/messages') return json(state.messages)
    throw new Error('unexpected ' + url)
  }
  const auto = createAutoSwitch({ fetchFn, now: () => T0, onPlan: p => plans.push(p) })
  const roster = rosterOf({ blue: ['me'], red: [] })
  await auto.onLobby(roster, lobbyOf())
  assert.equal(plans.length, 0)
  await auto.onChatEvent({ uri: CHAT, eventType: 'Create' })
  assert.deepEqual(plans, [{ lobbyKey: roster.lobbyKey, team1: ['Me', 'B'], team2: ['C'], sender: 'sender' }])
  // The same read again reports nothing new.
  await auto.onChatEvent({ uri: CHAT, eventType: 'Create' })
  assert.equal(plans.length, 1)
  await auto.onLobby(null, null)
  assert.equal(plans.at(-1), null)
  // A lobby joined later is read on request.
  await auto.onLobby(rosterOf({ blue: ['me'], red: [] }), lobbyOf())
  await auto.readPlan()
  assert.equal(plans.at(-1).team2[0], 'C')
  assert.deepEqual(auto.status(), null)
})

// --- the code on every team post ---

test('hand-typed, edited, copied and old-lobby team lines are not team posts', () => {
  const good = signed('【一队】Me、B')
  const base = { id: 1, timestamp: iso(T0 + 1), fromPuuid: 'sender', body: good }
  assert.deepEqual(teamPostOf(base, PARTY).line, { team: 'blue', names: ['Me', 'B'] })
  assert.equal(teamPostOf({ ...base, body: '【一队】Me、B' }, PARTY), null, 'typed by hand')
  assert.equal(teamPostOf({ ...base, body: good.replace('Me', 'Mx') }, PARTY), null, 'edited names')
  assert.equal(teamPostOf({ ...base, fromPuuid: 'other' }, PARTY), null, 'copied by another player')
  assert.equal(teamPostOf(base, 'other-party'), null, 'from a previous lobby')
  assert.equal(teamPostOf({ ...base, body: good.slice(0, -2) + '00〕' }, PARTY), null, 'wrong code')
  assert.equal(teamPostOf({ ...base, body: good.toLowerCase() }, PARTY), null, 'lowercase')
  // The code was made for team 1: the same code cannot carry a red line.
  assert.equal(teamPostOf({ ...base, body: good.replace('一队', '二队') }, PARTY), null, 'other team label')
  assert.equal(teamPostOf(base, ''), null)
})

test('planFrom, assignmentFrom and the notice ignore unverified lines and take verified ones', () => {
  const typed = [msg(1, '【一队】Me、B', T0 + 1, { raw: true }), msg(2, '【二队】C', T0 + 2, { raw: true })]
  assert.equal(planFrom(typed, PARTY), null)
  assert.equal(assignmentFrom(typed, ['Me'], T0, PARTY), null)
  assert.equal(newestTeamLineIgnored(typed, PARTY), true)
  const real = [msg(3, '【一队】Me、B', T0 + 3), msg(4, '【二队】C', T0 + 4)]
  assert.deepEqual(planFrom([...typed, ...real], PARTY), { team1: ['Me', 'B'], team2: ['C'] })
  assert.equal(assignmentFrom([...typed, ...real], ['C'], T0, PARTY), 'red')
  assert.equal(newestTeamLineIgnored([...typed, ...real], PARTY), false)
  // A typed line after the real ones is the newest and is ignored; the plan stays.
  const later = [...real, msg(5, '【一队】C', T0 + 5, { raw: true })]
  assert.equal(newestTeamLineIgnored(later, PARTY), true)
  assert.deepEqual(planFrom(later, PARTY), { team1: ['Me', 'B'], team2: ['C'] })
  assert.equal(newestTeamLineIgnored([msg(6, 'hello', T0)], PARTY), false)
})

test('team lines pair only with the same sender and the same send', () => {
  const one = (id, text, ms, opts) => msg(id, text, ms, opts)
  assert.deepEqual(planFrom([one(1, '【一队】A', T0), one(2, '【二队】C', T0 + 1, { nonce: 'BBB' })], PARTY), { team1: [], team2: ['C'] })
  assert.deepEqual(planFrom([one(1, '【一队】A', T0), one(2, '【二队】C', T0 + 1, { from: 'p2' })], PARTY), { team1: [], team2: ['C'] })
  assert.deepEqual(planFrom([one(1, '【一队】A', T0), one(2, '【二队】C', T0 + 1)], PARTY), { team1: ['A'], team2: ['C'] })
  assert.deepEqual(planFrom([one(1, '【一队】A', T0)], PARTY), { team1: ['A'], team2: [] })
})

test('the ignored-line flag appears and goes with a verified post', async () => {
  const flags = []
  const state = { messages: [msg(1, '【一队】Me、B', T0 + 1, { raw: true })] }
  const fetchFn = async url => {
    const json = body => ({ ok: true, status: 200, json: async () => body })
    if (url === '/lol-summoner/v1/current-summoner') return json({ puuid: 'me', gameName: 'Me', tagLine: 'NA1' })
    if (url === '/lol-chat/v1/conversations') return json([{ id: 'c1', type: 'customGame' }])
    if (url === '/lol-chat/v1/conversations/c1/messages') return json(state.messages)
    throw new Error('unexpected ' + url)
  }
  const auto = createAutoSwitch({ fetchFn, now: () => T0, onIgnored: v => flags.push(v) })
  await auto.onLobby(rosterOf({ blue: ['me'], red: [] }), lobbyOf())
  await auto.readPlan()
  assert.deepEqual(flags, [true])
  state.messages = [...state.messages, msg(2, '【一队】Me、B', T0 + 2)]
  await auto.onChatEvent({ uri: CHAT })
  assert.deepEqual(flags, [true, false])
})

test('an ignored line is reported with its message key, a newer one reports again', async () => {
  const reports = []
  const state = { messages: [msg(1, '【一队】Me、B', T0 + 1, { raw: true })] }
  const fetchFn = async url => {
    const json = body => ({ ok: true, status: 200, json: async () => body })
    if (url === '/lol-summoner/v1/current-summoner') return json({ puuid: 'me', gameName: 'Me', tagLine: 'NA1' })
    if (url === '/lol-chat/v1/conversations') return json([{ id: 'c1', type: 'customGame' }])
    if (url === '/lol-chat/v1/conversations/c1/messages') return json(state.messages)
    throw new Error('unexpected ' + url)
  }
  const auto = createAutoSwitch({ fetchFn, now: () => T0, onIgnored: (v, key) => reports.push([v, key]) })
  await auto.onLobby(rosterOf({ blue: ['me'], red: [] }), lobbyOf())
  await auto.readPlan()
  await auto.onChatEvent({ uri: CHAT })
  assert.deepEqual(reports, [[true, 'id:1']])
  state.messages = [...state.messages, msg(2, '【二队】C', T0 + 2, { raw: true })]
  await auto.onChatEvent({ uri: CHAT })
  assert.deepEqual(reports, [[true, 'id:1'], [true, 'id:2']])
})

test('parseTeamLine reads numbered lines, names with digits and spaces included', () => {
  assert.deepEqual(parseTeamLine('【一队】1. Ann 2. Team 1 Bob 3. Bob 2 4. 小狐狸Fox#0507'), {
    team: 'blue',
    names: ['Ann', 'Team 1 Bob', 'Bob 2', '小狐狸Fox#0507']
  })
  assert.deepEqual(parseTeamLine('[Team 2] 1. Cy'), { team: 'red', names: ['Cy'] })
  assert.deepEqual(parseTeamLine('【二隊】1. Cy 2. Dee'), { team: 'red', names: ['Cy', 'Dee'] })
  // Lines from older versions still read.
  assert.deepEqual(parseTeamLine('【一队 均分53】Ann、Bob'), { team: 'blue', names: ['Ann', 'Bob'] })
})

test('parseTeamLine reads Korean team lines', () => {
  assert.deepEqual(parseTeamLine('[1팀] 1. Ann 2. Bob'), { team: 'blue', names: ['Ann', 'Bob'] })
  assert.deepEqual(parseTeamLine('[2팀] 1. 페이커'), { team: 'red', names: ['페이커'] })
})

test('a newer post from another player replaces the plan and names its sender', async () => {
  const plans = []
  const state = { messages: [msg(1, '[Team 1] 1. Me 2. B', T0 + 1, { from: 'me', nonce: 'AAA' }), msg(2, '[Team 2] 1. C', T0 + 2, { from: 'me', nonce: 'AAA' })] }
  const fetchFn = async url => {
    const json = body => ({ ok: true, status: 200, json: async () => body })
    if (url === '/lol-summoner/v1/current-summoner') return json({ puuid: 'me', gameName: 'Me', tagLine: 'NA1' })
    if (url === '/lol-chat/v1/conversations') return json([{ id: 'c1', type: 'customGame' }])
    if (url === '/lol-chat/v1/conversations/c1/messages') return json(state.messages)
    throw new Error('unexpected ' + url)
  }
  const auto = createAutoSwitch({ fetchFn, now: () => T0, onPlan: p => plans.push(p) })
  await auto.onLobby(rosterOf({ blue: ['me'], red: [] }), lobbyOf())
  await auto.onChatEvent({ uri: CHAT, eventType: 'Create' })
  assert.equal(plans.at(-1).sender, 'me')
  state.messages.push(
    msg(3, '[Team 1] 1. C', T0 + 10, { from: 'other', nonce: 'BBB' }),
    msg(4, '[Team 2] 1. Me 2. B', T0 + 11, { from: 'other', nonce: 'BBB' })
  )
  await auto.onChatEvent({ uri: CHAT, eventType: 'Create' })
  assert.deepEqual(plans.at(-1), { lobbyKey: 'party', team1: ['C'], team2: ['Me', 'B'], sender: 'other' })
})
