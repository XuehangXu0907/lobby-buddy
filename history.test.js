import test, { mock, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { sgpBaseFrom, fromClientGame, fetchMayhemGames, createRatings, recentCustomTeams, clearTeamsCache } from './history.js'

// Fallbacks and failures log a warning; keep the output clean and let tests read it.
let warn
beforeEach(() => {
  warn = mock.method(console, 'warn', () => {})
})
afterEach(() => {
  warn.mock.restore()
})
const warnTexts = () => warn.mock.calls.map(call => call.arguments.map(String).join(' '))

const ENDPOINT = 'https://player-preferences-usw2.pp.sgp.pvp.net'
const SGP = 'https://usw2-red.pp.sgp.pvp.net'
const PUUID = 'me'

const reply = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body })

// Fake fetch: routes maps a URL (or a function of the URL) to a response.
function fakeFetch(routes) {
  const calls = []
  const fn = async (url, init) => {
    calls.push({ url, init })
    for (const [key, handler] of routes) {
      if (typeof key === 'string' ? url === key : key.test(url)) {
        return typeof handler === 'function' ? handler(url, init) : handler
      }
    }
    return reply({}, 404)
  }
  fn.calls = calls
  return fn
}

const clientBase = [
  ['/entitlements/v1/token', reply({ accessToken: 'tok' })],
  ['/lol-platform-config/v1/namespaces/PlayerPreferences', reply({ ServiceEndpoint: ENDPOINT })]
]

// Games i minutes before the test run, so they are within the last two months.
const RECENT = Date.now()
const DAY = 24 * 3600 * 1000
const sgpGame = (i, mode, type = 'MATCHED_GAME', created = RECENT - i * 60000) => ({
  metadata: { matchId: `m${i}` },
  json: { gameMode: mode, gameType: type, gameCreation: created, gameDuration: 900, participants: [] }
})

test('sgpBaseFrom maps the player preferences endpoint', () => {
  assert.equal(sgpBaseFrom(ENDPOINT), SGP)
  assert.equal(sgpBaseFrom('https://example.com'), null)
  assert.equal(sgpBaseFrom(undefined), null)
})

test('fetchMayhemGames stops at 50 KIWI games and sends only the bearer header', async () => {
  const page = Array.from({ length: 50 }, (_, i) => sgpGame(i, 'KIWI'))
  const fetchFn = fakeFetch([...clientBase, [/SUMMARY/, reply({ games: page })]])
  const out = await fetchMayhemGames(PUUID, fetchFn)
  assert.equal(out.games.length, 50)
  const sgpCalls = fetchFn.calls.filter(c => c.url.startsWith(SGP))
  assert.equal(sgpCalls.length, 1)
  assert.equal(sgpCalls[0].url, `${SGP}/match-history-query/v1/products/lol/player/me/SUMMARY?startIndex=0&count=50`)
  assert.deepEqual(sgpCalls[0].init.headers, { Authorization: 'Bearer tok' })
})

test('two SGP pages with 40 KIWI games in total', async () => {
  const page0 = Array.from({ length: 50 }, (_, i) => sgpGame(i, i < 25 ? 'KIWI' : 'ARAM'))
  const page1 = Array.from({ length: 30 }, (_, i) => sgpGame(100 + i, i < 15 ? 'KIWI' : 'ARAM'))
  const fetchFn = fakeFetch([
    ...clientBase,
    [/startIndex=0&/, reply({ games: page0 })],
    [/startIndex=50&/, reply({ games: page1 })]
  ])
  const out = await fetchMayhemGames(PUUID, fetchFn)
  assert.equal(out.source, 'sgp')
  assert.equal(out.games.length, 40)
  assert.equal(fetchFn.calls.filter(c => c.url.startsWith(SGP)).length, 2)
})

test('custom Mayhem games do not count toward the 50 games', async () => {
  const page0 = Array.from({ length: 50 }, (_, i) => sgpGame(i, 'KIWI', i < 20 ? 'CUSTOM_GAME' : 'MATCHED_GAME'))
  const page1 = Array.from({ length: 50 }, (_, i) => sgpGame(100 + i, 'KIWI'))
  const fetchFn = fakeFetch([
    ...clientBase,
    [/startIndex=0&/, reply({ games: page0 })],
    [/startIndex=50&/, reply({ games: page1 })]
  ])
  const out = await fetchMayhemGames(PUUID, fetchFn)
  assert.equal(out.games.length, 50)
  assert.ok(out.games.every(g => g.gameType === 'MATCHED_GAME'))
  assert.equal(fetchFn.calls.filter(c => c.url.startsWith(SGP)).length, 2)
})

test('a player with few Mayhem games is read further back until 50 matchmade games', async () => {
  // Each page: 5 matchmade Mayhem games among 45 Summoner's Rift games.
  const page = start => Array.from({ length: 50 }, (_, i) => sgpGame(start + i, i < 5 ? 'KIWI' : 'CLASSIC'))
  const fetchFn = fakeFetch([
    ...clientBase,
    [/SUMMARY/, url => reply({ games: page(Number(/startIndex=(\d+)/.exec(url)[1])) })]
  ])
  const out = await fetchMayhemGames(PUUID, fetchFn)
  assert.equal(out.games.length, 50)
  assert.equal(fetchFn.calls.filter(c => c.url.startsWith(SGP)).length, 10)
})

test('history is read at most 1000 games back', async () => {
  const page = Array.from({ length: 50 }, (_, i) => sgpGame(i, 'CLASSIC'))
  const fetchFn = fakeFetch([...clientBase, [/SUMMARY/, reply({ games: page })]])
  const out = await fetchMayhemGames(PUUID, fetchFn)
  assert.equal(out.games.length, 0)
  const sgpCalls = fetchFn.calls.filter(c => c.url.startsWith(SGP))
  assert.equal(sgpCalls.length, 20)
  assert.ok(sgpCalls[19].url.includes('startIndex=950&'))
})

test('games older than two months do not count and end the reading', async () => {
  const now = () => RECENT
  // Newest first: 30 games from the last 30 days, then 20 from 61 days back on.
  const page0 = Array.from({ length: 50 }, (_, i) => sgpGame(i, 'KIWI', 'MATCHED_GAME', RECENT - (i < 30 ? i : 31 + i) * DAY))
  const fetchFn = fakeFetch([...clientBase, [/SUMMARY/, reply({ games: page0 })]])
  const out = await fetchMayhemGames(PUUID, fetchFn, { now })
  assert.equal(out.games.length, 30)
  assert.equal(fetchFn.calls.filter(c => c.url.startsWith(SGP)).length, 1)
})

const clientDetail = id => ({
  gameId: id,
  gameMode: 'KIWI',
  gameType: 'MATCHED_GAME',
  gameCreation: 1000 + id,
  gameDuration: 900,
  participants: [
    { participantId: 1, teamId: 100, championId: 64, stats: { win: true, kills: 5, deaths: 2, assists: 3, totalDamageDealtToChampions: 1000, damageDealtToTurrets: 70, totalMinionsKilled: 9 } },
    { participantId: 2, teamId: 200, stats: { win: false, kills: 1, assists: 1 } }
  ],
  participantIdentities: [
    { participantId: 1, player: { puuid: 'me' } },
    { participantId: 2, player: { puuid: 'other' } }
  ]
})

test('fromClientGame maps puuid, team and stats', () => {
  const game = fromClientGame(clientDetail(7))
  assert.equal(game.gameMode, 'KIWI')
  assert.equal(game.gameCreation, 1007)
  assert.equal(game.gameDuration, 900)
  const me = game.participants.find(p => p.puuid === 'me')
  assert.equal(me.teamId, 100)
  assert.equal(me.win, true)
  assert.equal(me.kills, 5)
  assert.equal(me.deaths, 2)
  assert.equal(me.championId, 64)
  assert.equal(me.totalDamageDealtToChampions, 1000)
  assert.equal(me.damageDealtToBuildings, 70)
  assert.equal(me.totalMinionsKilled, 9)
  assert.equal(me.totalHealsOnTeammates, undefined)
  assert.equal(game.participants.find(p => p.puuid === 'other').teamId, 200)
})

test('an SGP failure falls back to the client API', async () => {
  const list = { games: { games: [
    { gameId: 1, gameMode: 'KIWI', gameType: 'MATCHED_GAME' },
    { gameId: 2, gameMode: 'ARAM' },
    { gameId: 5, gameMode: 'KIWI', gameType: 'CUSTOM_GAME' },
    { gameId: 6, gameMode: 'KIWI', gameType: 'MATCHED_GAME', gameCreation: RECENT - 61 * DAY },
    { gameId: 3, gameMode: 'KIWI', gameType: 'MATCHED_GAME' },
    { gameId: 4, gameMode: 'KIWI', gameType: 'MATCHED_GAME' }
  ] } }
  const fetchFn = fakeFetch([
    ...clientBase,
    [/SUMMARY/, reply({}, 403)],
    ['/lol-match-history/v1/products/lol/me/matches?begIndex=0&endIndex=99', reply(list)],
    ['/lol-match-history/v1/games/1', reply(clientDetail(1))],
    ['/lol-match-history/v1/games/3', reply({}, 500)],
    ['/lol-match-history/v1/games/4', reply(clientDetail(4))]
  ])
  const out = await fetchMayhemGames(PUUID, fetchFn)
  assert.equal(out.source, 'client')
  assert.deepEqual(out.games.map(g => g.gameCreation).sort(), [1001, 1004])
  assert.ok(!fetchFn.calls.some(c => ['/games/2', '/games/5', '/games/6'].some(end => c.url.endsWith(end))))
})

test('a missing SGP base falls back to the client API', async () => {
  const fetchFn = fakeFetch([
    ['/entitlements/v1/token', reply({ accessToken: 'tok' })],
    ['/lol-platform-config/v1/namespaces/PlayerPreferences', reply({ ServiceEndpoint: 'https://example.com' })],
    [/matches\?/, reply({ games: { games: [] } })]
  ])
  const out = await fetchMayhemGames(PUUID, fetchFn)
  assert.equal(out.source, 'client')
  assert.deepEqual(out.games, [])
  assert.ok(!fetchFn.calls.some(c => c.url.startsWith('https://')))
})

test('the token never appears in a thrown error', async () => {
  const fetchFn = async url => {
    if (url === '/entitlements/v1/token') return reply({ accessToken: 'secret-tok' })
    throw new Error('boom')
  }
  await assert.rejects(fetchMayhemGames(PUUID, fetchFn), err => !String(err.message).includes('secret-tok'))
})

// Fetch that answers SGP with one game for the asked puuid and tracks concurrency.
function ratingFetch({ failFor, source = 'sgp' } = {}) {
  const state = { inFlight: 0, peak: 0, player: 0 }
  const fn = async url => {
    if (url === '/entitlements/v1/token') {
      state.inFlight += 1
      state.peak = Math.max(state.peak, state.inFlight)
      await new Promise(resolve => setTimeout(resolve, 5))
      state.inFlight -= 1
      return reply({ accessToken: 'tok' })
    }
    if (url.includes('PlayerPreferences')) return reply({ ServiceEndpoint: ENDPOINT })
    state.player += 1
    const puuid = /player\/([^/]+)\/SUMMARY/.exec(url)
    if (source === 'client') return reply({}, 403)
    if (failFor && puuid && puuid[1] === failFor) throw new Error('down')
    return reply({ games: [] })
  }
  fn.state = state
  return fn
}

test('createRatings limits parallel players and calls onChange per player', async () => {
  const fetchFn = ratingFetch()
  const ratings = createRatings({ fetchFn, concurrency: 4 })
  const puuids = Array.from({ length: 10 }, (_, i) => `p${i}`)
  let changes = 0
  await ratings.load(puuids, () => { changes += 1 })
  assert.ok(fetchFn.state.peak <= 4, `peak ${fetchFn.state.peak}`)
  assert.ok(fetchFn.state.peak >= 2)
  assert.equal(changes, 10)
  const entry = ratings.get('p3')
  assert.equal(entry.state, 'ready')
  assert.equal(entry.source, 'sgp')
  assert.equal(entry.rating.mark, 'none')
  assert.equal(ratings.get('unknown'), undefined)
})

test('a ready entry is reused before the ttl and refetched after', async () => {
  let clock = 0
  const fetchFn = ratingFetch()
  const ratings = createRatings({ fetchFn, now: () => clock, ttlMs: 1800000 })
  await ratings.load(['a'], () => {})
  const first = fetchFn.state.player
  clock = 1000
  await ratings.load(['a'], () => {})
  assert.equal(fetchFn.state.player, first)
  clock = 1800001
  await ratings.load(['a'], () => {})
  assert.equal(fetchFn.state.player, first + 1)
})

test('a throwing fetch marks the player failed', async () => {
  const fetchFn = async () => { throw new Error('offline') }
  const ratings = createRatings({ fetchFn })
  let changes = 0
  await ratings.load(['a', 'b'], () => { changes += 1 })
  assert.equal(ratings.get('a').state, 'failed')
  assert.equal(ratings.get('b').state, 'failed')
  assert.equal(changes, 2)
})

test('a loading entry is visible while the fetch runs', async () => {
  const fetchFn = ratingFetch()
  const ratings = createRatings({ fetchFn })
  const done = ratings.load(['a'], () => {})
  assert.equal(ratings.get('a').state, 'loading')
  await done
})

test('a client-fallback player is ready with source client', async () => {
  const fetchFn = fakeFetch([
    ...clientBase,
    [/SUMMARY/, reply({}, 403)],
    [/matches\?/, reply({ games: { games: [{ gameId: 1, gameMode: 'KIWI', gameType: 'MATCHED_GAME' }] } })],
    ['/lol-match-history/v1/games/1', reply(clientDetail(1))]
  ])
  const ratings = createRatings({ fetchFn })
  await ratings.load(['me'], () => {})
  const entry = ratings.get('me')
  assert.equal(entry.state, 'ready')
  assert.equal(entry.source, 'client')
  assert.equal(entry.rating.count, 1)
})

// --- why a fallback ran or a player failed is logged, never the token

test('an SGP failure logs the status, not the token or the request', async () => {
  const fetchFn = fakeFetch([
    ['/entitlements/v1/token', reply({ accessToken: 'secret-tok' })],
    ['/lol-platform-config/v1/namespaces/PlayerPreferences', reply({ ServiceEndpoint: ENDPOINT })],
    [/SUMMARY/, reply({}, 403)],
    [/matches\?/, reply({ games: { games: [] } })]
  ])
  const out = await fetchMayhemGames(PUUID, fetchFn)
  assert.equal(out.source, 'client')
  const texts = warnTexts()
  assert.equal(texts.length, 1)
  assert.match(texts[0], /^\[lobby-buddy\] /)
  assert.match(texts[0], /403/)
  for (const secret of ['secret-tok', 'startIndex', SGP]) assert.ok(!texts[0].includes(secret), secret)
})

test('an error that echoes the request is scrubbed before it is logged', async () => {
  const fetchFn = async (url, init) => {
    if (url === '/entitlements/v1/token') return reply({ accessToken: 'secret-tok' })
    if (url.includes('PlayerPreferences')) return reply({ ServiceEndpoint: ENDPOINT })
    if (url.startsWith(SGP)) throw new Error(`GET ${url} failed (${init.headers.Authorization}) token=secret-tok`)
    return reply({ games: { games: [] } })
  }
  const out = await fetchMayhemGames(PUUID, fetchFn)
  assert.equal(out.source, 'client')
  const texts = warnTexts()
  assert.equal(texts.length, 1)
  assert.match(texts[0], /failed/)
  for (const secret of ['secret-tok', 'startIndex', 'usw2-red']) assert.ok(!texts[0].includes(secret), secret)
})

test('a failed player logs why', async () => {
  const fetchFn = async () => {
    throw new Error('offline')
  }
  const ratings = createRatings({ fetchFn })
  await ratings.load(['a'], () => {})
  assert.equal(ratings.get('a').state, 'failed')
  assert.ok(warnTexts().some(t => /^\[lobby-buddy\] rating .*offline/.test(t)), warnTexts().join('\n'))
})

// --- client fallback: limited detail requests, shared games fetched once

const detailId = url => Number(url.split('/').pop())

test('the client fallback keeps at most 4 detail requests in flight for one player', async () => {
  const state = { inFlight: 0, peak: 0, calls: 0 }
  const ids = Array.from({ length: 12 }, (_, i) => i + 1)
  const fetchFn = fakeFetch([
    ...clientBase,
    [/SUMMARY/, reply({}, 403)],
    [/matches\?/, reply({ games: { games: ids.map(gameId => ({ gameId, gameMode: 'KIWI', gameType: 'MATCHED_GAME' })) } })],
    [/^\/lol-match-history\/v1\/games\/\d+$/, async url => {
      state.calls += 1
      state.inFlight += 1
      state.peak = Math.max(state.peak, state.inFlight)
      await new Promise(resolve => setTimeout(resolve, 2))
      state.inFlight -= 1
      return reply(clientDetail(detailId(url)))
    }]
  ])
  const out = await fetchMayhemGames(PUUID, fetchFn)
  assert.equal(state.calls, 12)
  assert.ok(state.peak <= 4, `peak ${state.peak}`)
  assert.ok(state.peak >= 2, `peak ${state.peak}`)
  assert.deepEqual(out.games.map(g => g.gameCreation), ids.map(id => 1000 + id))
})

test('createRatings fetches a game shared by two players once and retries a failed one', async () => {
  const detailCalls = []
  let failGame2 = true
  const fetchFn = fakeFetch([
    ...clientBase,
    [/SUMMARY/, reply({}, 403)],
    [/products\/lol\/a\/matches/, reply({ games: { games: [{ gameId: 1, gameMode: 'KIWI', gameType: 'MATCHED_GAME' }, { gameId: 2, gameMode: 'KIWI', gameType: 'MATCHED_GAME' }] } })],
    [/products\/lol\/b\/matches/, reply({ games: { games: [{ gameId: 1, gameMode: 'KIWI', gameType: 'MATCHED_GAME' }, { gameId: 3, gameMode: 'KIWI', gameType: 'MATCHED_GAME' }] } })],
    [/^\/lol-match-history\/v1\/games\/\d+$/, url => {
      detailCalls.push(detailId(url))
      if (detailId(url) === 2 && failGame2) return reply({}, 500)
      return reply(clientDetail(detailId(url)))
    }]
  ])
  let clock = 0
  const ratings = createRatings({ fetchFn, now: () => clock, ttlMs: 1000 })
  await ratings.load(['a', 'b'], () => {})
  assert.deepEqual([...detailCalls].sort(), [1, 2, 3])
  assert.equal(ratings.get('a').state, 'ready')
  assert.equal(ratings.get('b').state, 'ready')
  // After the ttl, only the game that failed is read again.
  clock = 5000
  failGame2 = false
  detailCalls.length = 0
  await ratings.load(['a', 'b'], () => {})
  assert.deepEqual(detailCalls, [2])
})

// --- recentCustomTeams

const customList = games => reply({ games: { games } })
const listed = (id, at, gameType = 'CUSTOM_GAME') => ({ gameId: id, gameCreation: at, gameType, gameMode: 'KIWI' })
const customDetail = (id, at) => ({
  gameId: id,
  gameMode: 'KIWI',
  gameCreation: at,
  participants: [1, 2, 3, 4].map(n => ({ participantId: n, teamId: n <= 2 ? 100 : 200, stats: {} })),
  participantIdentities: [1, 2, 3, 4].map(n => ({ participantId: n, player: { puuid: `g${id}p${n}` } }))
})

test('recentCustomTeams keeps the 2 newest CUSTOM_GAME games, newest first, with their teams', async () => {
  clearTeamsCache()
  const fetchFn = fakeFetch([
    [/matches\?/, customList([listed(1, 1000), listed(2, 5000, 'MATCHED_GAME'), listed(3, 3000), listed(4, 4000), listed(5, 2000)])],
    [/games\/(\d+)$/, url => reply(customDetail(Number(/(\d+)$/.exec(url)[1]), 0))]
  ])
  const games = await recentCustomTeams('me', fetchFn)
  assert.equal(games.length, 2)
  assert.deepEqual(fetchFn.calls.filter(c => /games\/\d+$/.test(c.url)).map(c => c.url.split('/').pop()).sort(), ['3', '4'])
  assert.deepEqual(games.map(g => g.at), [4000, 3000], 'the list time stands in for a missing detail time')
  assert.deepEqual(games[0].teams, [['g4p1', 'g4p2'], ['g4p3', 'g4p4']])
})

test('recentCustomTeams takes a game of any age and uses the list time without a detail time', async () => {
  clearTeamsCache()
  const fetchFn = fakeFetch([
    [/matches\?/, customList([listed(7, 1)])],
    ['/lol-match-history/v1/games/7', reply({ ...customDetail(7, undefined), gameCreation: undefined })]
  ])
  const games = await recentCustomTeams('old', fetchFn)
  assert.deepEqual(games.map(g => g.at), [1])
})

test('recentCustomTeams caches for 5 minutes and shares the game cache', async () => {
  clearTeamsCache()
  let clock = 1000
  const fetchFn = fakeFetch([
    [/matches\?/, customList([listed(1, 900)])],
    [/games\/1$/, reply(customDetail(1, 900))]
  ])
  const gameCache = new Map()
  await recentCustomTeams('me', fetchFn, { now: () => clock, gameCache })
  const calls = fetchFn.calls.length
  await recentCustomTeams('me', fetchFn, { now: () => clock + 299000, gameCache })
  assert.equal(fetchFn.calls.length, calls, 'cached')
  assert.ok(gameCache.has(1))
  clock += 300001
  await recentCustomTeams('me', fetchFn, { now: () => clock, gameCache })
  assert.equal(fetchFn.calls.filter(c => /matches\?/.test(c.url)).length, 2)
  assert.equal(fetchFn.calls.filter(c => /games\/1$/.test(c.url)).length, 1, 'game detail read once')
})

test('recentCustomTeams returns [] on failure, warns without URLs and retries next time', async () => {
  clearTeamsCache()
  const failing = async () => {
    throw new Error('GET https://secret.example/x?token=abc failed')
  }
  assert.deepEqual(await recentCustomTeams('me', failing), [])
  const text = warnTexts().join('\n')
  assert.ok(text.includes('[lobby-buddy]'))
  assert.ok(!text.includes('secret.example') && !text.includes('abc'))
  const ok = fakeFetch([[/matches\?/, customList([])]])
  assert.deepEqual(await recentCustomTeams('me', ok), [])
  assert.equal(ok.calls.length, 1, 'the failure was not cached')
})

test('recentCustomTeams skips a game whose details cannot be read', async () => {
  clearTeamsCache()
  const fetchFn = fakeFetch([
    [/matches\?/, customList([listed(1, 2000), listed(2, 1000)])],
    ['/lol-match-history/v1/games/1', reply({}, 500)],
    ['/lol-match-history/v1/games/2', reply(customDetail(2, 1000))]
  ])
  assert.deepEqual((await recentCustomTeams('me', fetchFn)).map(g => g.at), [1000])
})
