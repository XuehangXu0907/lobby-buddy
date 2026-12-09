import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SHUFFLE_LOCK_MS,
  postStart,
  lockRemaining,
  createShuffleLock,
  guardShuffle
} from './shuffle-lock.js'
import { createAutoSwitch, parseTeamLine } from './autoswitch.js'
import { signLine } from './post-code.js'
import { buildActionState } from './index.js'
import { setLanguage, t } from './i18n.js'

const T0 = Date.parse('2026-12-09T10:00:00Z')
const iso = ms => new Date(ms).toISOString()

test('the lock lasts 20 s', () => assert.equal(SHUFFLE_LOCK_MS, 20000))

test('postStart: live posts count from first sight, history from the earlier time', () => {
  assert.equal(postStart({ firstSeen: 1000, timestamp: 400, live: true }), 1000)
  assert.equal(postStart({ firstSeen: 1000, timestamp: 400, live: false }), 400)
  assert.equal(postStart({ firstSeen: 1000, timestamp: 1500, live: false }), 1000)
  assert.equal(postStart({ firstSeen: 1000, timestamp: NaN, live: false }), 1000)
})

test('lockRemaining rounds up to whole seconds and is 0 when unlocked', () => {
  assert.equal(lockRemaining(10000, 0), 10)
  assert.equal(lockRemaining(10000, 1), 10)
  assert.equal(lockRemaining(10000, 9001), 1)
  assert.equal(lockRemaining(10000, 10000), 0)
  assert.equal(lockRemaining(10000, 20000), 0)
  assert.equal(lockRemaining(0, 5), 0)
})

function lockHarness() {
  const clock = { t: T0 }
  const ticks = { fns: new Map(), next: 1 }
  const changes = []
  const lock = createShuffleLock({
    now: () => clock.t,
    onChange: () => changes.push(lock.remaining()),
    setTick: fn => {
      const id = ticks.next++
      ticks.fns.set(id, fn)
      return id
    },
    clearTick: id => ticks.fns.delete(id)
  })
  const advance = ms => {
    clock.t += ms
    for (const fn of [...ticks.fns.values()]) fn()
  }
  return { lock, clock, ticks, changes, advance }
}

test('a post locks for 20 s from its start; works at exactly 20 s; no interval when unlocked', () => {
  const h = lockHarness()
  assert.equal(h.ticks.fns.size, 0)
  h.lock.postedAt(T0)
  assert.equal(h.lock.remaining(), 20)
  assert.equal(h.ticks.fns.size, 1)
  h.advance(1000)
  assert.equal(h.lock.remaining(), 19)
  h.advance(18999)
  assert.equal(h.lock.remaining(), 1)
  assert.equal(h.ticks.fns.size, 1)
  h.advance(1)
  assert.equal(h.lock.remaining(), 0)
  assert.equal(h.lock.locked, false)
  assert.equal(h.ticks.fns.size, 0, 'the interval stopped')
  assert.equal(h.changes.at(-1), 0, 'the lock listener is told it ended')
})

test('an older post never shortens a lock; a newer one extends it', () => {
  const h = lockHarness()
  h.lock.postedAt(T0 + 5000)
  h.lock.postedAt(T0 - 5000)
  assert.equal(h.lock.remaining(), 25)
  h.lock.postedAt(T0 + 8000)
  assert.equal(h.lock.remaining(), 28)
  assert.equal(h.ticks.fns.size, 1, 'one interval only')
})

test('a post that is already 20 s old does not lock', () => {
  const h = lockHarness()
  h.lock.postedAt(T0 - 30000)
  assert.equal(h.lock.remaining(), 0)
  assert.equal(h.ticks.fns.size, 0)
  assert.equal(h.changes.length, 0)
})

test('leaving the lobby clears the lock and the interval', () => {
  const h = lockHarness()
  h.lock.postedAt(T0)
  h.lock.clear()
  assert.equal(h.lock.remaining(), 0)
  assert.equal(h.ticks.fns.size, 0)
})

test('guardShuffle refuses while locked and runs at exactly 20 s', () => {
  const h = lockHarness()
  let runs = 0
  const refusals = []
  const shuffle = guardShuffle(h.lock, () => runs++, n => refusals.push(n))
  assert.equal(shuffle(), true)
  assert.equal(runs, 1)
  h.lock.postedAt(T0)
  h.clock.t += 5000
  assert.equal(shuffle(), false)
  assert.equal(runs, 1, 'the result was not touched')
  assert.deepEqual(refusals, [15])
  h.clock.t = T0 + 19999
  assert.equal(shuffle(), false)
  h.clock.t = T0 + 20000
  assert.equal(shuffle(), true)
  assert.equal(runs, 2)
})

test('toast and button texts in every language', () => {
  const expected = {
    en: ['Teams were just posted — shuffle again in 7s', 'Shuffle 7s'],
    'zh-Hans': ['刚发过分队，7 秒后才能再随机', '随机分队 7s'],
    'zh-Hant': ['剛發過分隊，7 秒後才能再隨機', '隨機分隊 7s']
  }
  for (const [lang, [toast, button]] of Object.entries(expected)) {
    setLanguage(lang)
    assert.equal(t('toastShuffleLocked', { n: 7 }), toast)
    assert.equal(t('shuffleLocked', { n: 7 }), button)
  }
  setLanguage('zh-Hans')
})

function buttons(shuffleLock) {
  const p = id => ({ puuid: id, team: 'blue', level: 30 })
  return buildActionState({
    roster: { lobbyKey: 'k', players: [p('a')], spectators: [], bots: { blue: 0, red: 0 }, teamSize: 5 },
    result: null,
    nameOf: id => id,
    shuffleLock
  })
}

test('the shuffle button is disabled with the countdown, enabled after', () => {
  assert.deepEqual([buttons(12).shuffle.label, buttons(12).shuffle.disabled], ['随机分队 12s', true])
  assert.deepEqual([buttons(0).shuffle.label, buttons(0).shuffle.disabled], ['随机分队', false])
  assert.deepEqual([buttons(undefined).shuffle.label, buttons(undefined).shuffle.disabled], ['随机分队', false])
  assert.deepEqual(Object.keys(buttons(12)), ['shuffle', 'confirm', 'remind'], 'still three buttons in one row')
})

// --- chat reading: who locks, and from when ---

// A chat message as the chat server delivers it: team lines carry the plugin's
// code (made for the sender, the lobby 'party' and one send's nonce).
function signed(text, { from = 'sender', nonce = 'AAA', party = 'party' } = {}) {
  const line = parseTeamLine(text)
  if (!line) return text
  return signLine({ text, puuid: from, partyId: party, nonce, team: line.team === 'blue' ? 1 : 2 })
}
const msg = (id, body, ms, opts = {}) => ({
  id,
  body: signed(body, opts),
  fromPuuid: opts.from || 'sender',
  timestamp: iso(ms),
  type: 'chat'
})
const BLUE = '【一队 均分53】a、b'
const RED = '[Team 2 avg 50] c, d'
const REMIND = '请换边：a 去二队'

function chatHarness(messages) {
  const clock = { t: T0 }
  const state = { messages }
  const lock = createShuffleLock({
    now: () => clock.t,
    setTick: () => 1,
    clearTick: () => {}
  })
  const json = body => ({ ok: true, status: 200, json: async () => body })
  const fetchFn = async url => {
    if (url === '/lol-summoner/v1/current-summoner') return json({ puuid: 'me', gameName: 'Me', tagLine: 'NA1' })
    if (url === '/lol-chat/v1/conversations') return json([{ id: 'c1', type: 'customGame' }])
    if (url === '/lol-chat/v1/conversations/c1/messages') return json(state.messages)
    throw new Error('unexpected ' + url)
  }
  const auto = createAutoSwitch({ fetchFn, now: () => clock.t, onTeamPost: start => lock.postedAt(start) })
  const roster = { lobbyKey: 'party', players: [{ puuid: 'me', team: 'blue' }], spectators: [], bots: { blue: 0, red: 0 }, teamSize: 5 }
  const event = () => auto.onChatEvent({ uri: '/lol-chat/v1/conversations/c1/messages/9', eventType: 'Create' })
  return { clock, state, lock, auto, roster, event }
}

test('history on first read: a 5 s old post locks for 15 s, a 30 s old one does not', async () => {
  const a = chatHarness([msg(1, BLUE, T0 - 5000)])
  await a.auto.onLobby(a.roster, {})
  await a.auto.readPlan()
  assert.equal(a.lock.remaining(), 15)
  const b = chatHarness([msg(1, BLUE, T0 - 30000)])
  await b.auto.onLobby(b.roster, {})
  await b.auto.readPlan()
  assert.equal(b.lock.remaining(), 0)
})

test('a post by someone else arriving live locks from the time we saw it', async () => {
  const h = chatHarness([])
  await h.auto.onLobby(h.roster, {})
  await h.auto.readPlan()
  assert.equal(h.lock.remaining(), 0)
  h.clock.t = T0 + 4000
  // The timestamp is a little older (clock skew): live posts still count from first sight.
  h.state.messages = [msg(2, RED, T0 + 1000)]
  await h.event()
  assert.equal(h.lock.remaining(), 20)
})

test('a reminder line and other chat never lock', async () => {
  const h = chatHarness([])
  await h.auto.onLobby(h.roster, {})
  await h.auto.readPlan()
  h.state.messages = [msg(2, REMIND, T0), msg(3, 'hello', T0)]
  await h.event()
  assert.equal(h.lock.remaining(), 0)
})

test('a reload does not extend the lock; a re-read does not restart it', async () => {
  const h = chatHarness([])
  await h.auto.onLobby(h.roster, {})
  await h.auto.readPlan()
  h.clock.t = T0 + 3000
  h.state.messages = [msg(2, BLUE, T0 + 3000)]
  await h.event()
  assert.equal(h.lock.remaining(), 20)
  h.clock.t = T0 + 10000
  await h.event()
  assert.equal(h.lock.remaining(), 13, 'seen before: not restarted')
  // UI reload: fresh plugin state reads the same history 10 s later.
  const again = chatHarness(h.state.messages)
  again.clock.t = T0 + 10000
  await again.auto.onLobby(again.roster, {})
  await again.auto.readPlan()
  assert.equal(again.lock.remaining(), 13)
})

test('an older post read later never shortens the lock', async () => {
  const h = chatHarness([])
  await h.auto.onLobby(h.roster, {})
  await h.auto.readPlan()
  h.clock.t = T0 + 2000
  h.state.messages = [msg(2, BLUE, T0 + 2000)]
  await h.event()
  h.clock.t = T0 + 3000
  h.state.messages = [msg(1, RED, T0 - 9000), ...h.state.messages]
  await h.event()
  // The late-arriving old message counts from first sight (live), so it can only extend.
  assert.ok(h.lock.remaining() >= 19)
})

test('our own send locks at once, before any echo', () => {
  const h = lockHarness()
  h.lock.postedAt(h.clock.t)
  assert.equal(h.lock.remaining(), 20)
})

test('leaving the lobby resets what counts as seen, so a new lobby reads fresh history', async () => {
  const h = chatHarness([msg(1, BLUE, T0 - 5000)])
  await h.auto.onLobby(h.roster, {})
  await h.auto.readPlan()
  h.lock.clear()
  await h.auto.onLobby(null, null)
  h.state.messages = [msg(1, BLUE, T0 - 5000, { party: 'other' })]
  await h.auto.onLobby({ ...h.roster, lobbyKey: 'other' }, {})
  await h.auto.readPlan()
  assert.equal(h.lock.remaining(), 15, 'the same message is history again in the new lobby')
})

test('an unsigned or copied team line never locks; a signed one does', async () => {
  const h = chatHarness([])
  await h.auto.onLobby(h.roster, {})
  await h.auto.readPlan()
  h.state.messages = [
    { ...msg(2, BLUE, T0), body: BLUE },
    msg(3, BLUE, T0, { party: 'old-party' }),
    { ...msg(4, BLUE, T0), fromPuuid: 'someone-else' }
  ]
  await h.event()
  assert.equal(h.lock.remaining(), 0)
  h.state.messages = [...h.state.messages, msg(5, BLUE, T0)]
  await h.event()
  assert.equal(h.lock.remaining(), 20)
})
