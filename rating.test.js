import test from 'node:test'
import assert from 'node:assert/strict'
import { WEIGHTS, ROLE_ITEMS, itemScore, gameWeights, gameScore, playerRating, kdaRatio, ratingTone } from './rating.js'

const BASE = {
  kills: 5,
  assists: 5,
  totalDamageDealtToChampions: 10000,
  totalDamageTaken: 10000,
  timeCCingOthers: 10,
  totalHealsOnTeammates: 1000,
  totalDamageShieldedOnTeammates: 1000,
  damageDealtToBuildings: 500,
  totalMinionsKilled: 20,
  gameEndedInEarlySurrender: false,
  teamEarlySurrendered: false
}

// Players 0-4 are team 100, players 5-9 are team 200; overrides are keyed by index.
function game({ mode = 'KIWI', type = 'MATCHED_GAME', created = 1000, duration = 1200, players = {}, win = true } = {}) {
  const participants = []
  for (let i = 0; i < 10; i++) {
    const teamId = i < 5 ? 100 : 200
    participants.push({
      puuid: `p${i}`,
      teamId,
      win: teamId === 100 ? win : !win,
      ...BASE,
      ...(players[i] || {})
    })
  }
  return { gameMode: mode, gameType: type, gameCreation: created, gameDuration: duration, participants }
}

test('itemScore compares value with the team average', () => {
  assert.equal(itemScore(10, 10), 50)
  assert.equal(itemScore(30, 10), 100)
  assert.equal(itemScore(5, 0), 50)
  assert.equal(itemScore(undefined, 10), 50)
  assert.equal(itemScore(10, NaN), 50)
})

test('WEIGHTS sum to 1', () => {
  const sum = Object.values(WEIGHTS).reduce((a, b) => a + b, 0)
  assert.ok(Math.abs(sum - 1) < 1e-9)
})

test('gameScore of an average player is 50 plus the win term', () => {
  for (const win of [true, false]) {
    const result = gameScore(game({ win }), 'p0')
    for (const key of ['damage', 'kp', 'taken', 'cc', 'protect', 'structures', 'minions']) {
      assert.equal(result.items[key], 50, key)
    }
    assert.equal(result.items.win, win ? 100 : 0)
    const expected = 50 * (1 - WEIGHTS.win) + (win ? 100 : 0) * WEIGHTS.win
    assert.ok(Math.abs(result.score - expected) < 1e-9)
  }
})

test('gameScore: double damage against the team average caps at 100', () => {
  // Others deal 10000, player 30000 -> average 14000 -> ratio 2.14, capped
  const result = gameScore(game({ players: { 0: { totalDamageDealtToChampions: 30000 } } }), 'p0')
  assert.equal(result.items.damage, 100)
})

test('gameScore: damage below average scores below 50', () => {
  const result = gameScore(game({ players: { 0: { totalDamageDealtToChampions: 5000 } } }), 'p0')
  assert.ok(result.items.damage < 50)
})

test('gameScore: team with no kills gives kill participation 50', () => {
  const zero = { kills: 0, assists: 0 }
  const players = { 0: zero, 1: zero, 2: zero, 3: zero, 4: zero }
  assert.equal(gameScore(game({ players }), 'p0').items.kp, 50)
})

test('gameScore: kill participation compares ratios', () => {
  const result = gameScore(game({ players: { 0: { kills: 10, assists: 10 } } }), 'p0')
  assert.ok(result.items.kp > 50)
})

test('gameScore: protection counts heals plus shields', () => {
  const players = { 0: { totalHealsOnTeammates: 0, totalDamageShieldedOnTeammates: 9000 } }
  // player 9000 vs others 2000 -> average 3400 -> ratio 2.65, capped
  assert.equal(gameScore(game({ players }), 'p0').items.protect, 100)
  const low = { 0: { totalHealsOnTeammates: 0, totalDamageShieldedOnTeammates: 0 } }
  assert.equal(gameScore(game({ players: low }), 'p0').items.protect, 0)
})

test('gameScore: CC uses timeCCingOthers', () => {
  const result = gameScore(game({ players: { 0: { timeCCingOthers: 0 } } }), 'p0')
  assert.equal(result.items.cc, 0)
})

test('gameScore: structures use damageDealtToBuildings', () => {
  const result = gameScore(game({ players: { 0: { damageDealtToBuildings: 5000 } } }), 'p0')
  assert.equal(result.items.structures, 100)
})

test('gameScore: damage taken and minions use their own figures', () => {
  const players = { 0: { totalDamageTaken: 0, totalMinionsKilled: 0 } }
  const result = gameScore(game({ players }), 'p0')
  assert.equal(result.items.taken, 0)
  assert.equal(result.items.minions, 0)
})

test('gameScore: a missing figure for the player gives 50', () => {
  const result = gameScore(game({ players: { 0: { timeCCingOthers: undefined } } }), 'p0')
  assert.equal(result.items.cc, 50)
})

test('gameScore returns null for unusable games', () => {
  assert.equal(gameScore(game({ mode: 'CLASSIC' }), 'p0'), null)
  // Only matchmade games count: custom games are in-house matches.
  assert.equal(gameScore(game({ type: 'CUSTOM_GAME' }), 'p0'), null)
  assert.equal(gameScore(game({ type: null }), 'p0'), null)
  assert.equal(gameScore(game({ players: { 0: { gameEndedInEarlySurrender: true } } }), 'p0'), null)
  assert.equal(gameScore(game({ players: { 0: { teamEarlySurrendered: true } } }), 'p0'), null)
  assert.equal(gameScore(game({ duration: 200 }), 'p0'), null)
  assert.equal(gameScore(game(), 'nobody'), null)
})

const close = (a, b) => Math.abs(a - b) < 1e-9

test('gameWeights: the dropped role item shares its weight with the other three by their weights', () => {
  const role = WEIGHTS.damage + WEIGHTS.taken + WEIGHTS.cc + WEIGHTS.protect
  const noProtect = gameWeights('protect')
  assert.equal(noProtect.protect, 0)
  assert.ok(close(noProtect.damage, 0.2175))
  assert.ok(close(noProtect.taken, 0.18125))
  assert.ok(close(noProtect.cc, 0.18125))
  const noDamage = gameWeights('damage')
  assert.equal(noDamage.damage, 0)
  assert.ok(close(noDamage.taken, 0.2175))
  assert.ok(close(noDamage.cc, 0.2175))
  assert.ok(close(noDamage.protect, 0.145))
  for (const dropped of ROLE_ITEMS) {
    const weights = gameWeights(dropped)
    assert.ok(close(Object.values(weights).reduce((a, b) => a + b, 0), 1), dropped)
    assert.ok(close(ROLE_ITEMS.reduce((a, key) => a + weights[key], 0), role), dropped)
    for (const key of ['kp', 'win', 'structures', 'minions']) assert.equal(weights[key], WEIGHTS[key], key)
  }
})

test('gameScore drops the lowest role item: no heals or shields cost nothing', () => {
  const players = { 0: { totalHealsOnTeammates: 0, totalDamageShieldedOnTeammates: 0 } }
  const result = gameScore(game({ players }), 'p0')
  assert.equal(result.items.protect, 0)
  assert.equal(result.dropped, 'protect')
  // Every other item is 50 and the win is 100.
  assert.ok(close(result.score, 50 * (1 - WEIGHTS.win) + 100 * WEIGHTS.win))
})

test('gameScore drops low damage the same way for a support', () => {
  const players = { 0: { totalDamageDealtToChampions: 0, totalHealsOnTeammates: 9000 } }
  const result = gameScore(game({ win: false, players }), 'p0')
  assert.equal(result.items.damage, 0)
  assert.equal(result.items.protect, 100)
  assert.equal(result.dropped, 'damage')
  const weights = gameWeights('damage')
  const expected = Object.keys(WEIGHTS).reduce((a, key) => a + result.items[key] * weights[key], 0)
  assert.ok(close(result.score, expected))
})

test('gameScore drops only damage, damage taken, CC or protection', () => {
  const players = { 0: { totalMinionsKilled: 0, damageDealtToBuildings: 0, kills: 0, assists: 0, timeCCingOthers: 5 } }
  const result = gameScore(game({ players }), 'p0')
  assert.equal(result.dropped, 'cc')
  assert.equal(result.items.minions, 0)
  // A tie drops the first role item in order.
  assert.equal(gameScore(game(), 'p0').dropped, 'damage')
})

// A game in which p0 scores about `score`: only the win term changes, so use win/loss games.
function scoredGame(created, win) {
  return game({ created, win })
}

test('playerRating with no games is neutral', () => {
  const result = playerRating([], 'p0')
  assert.equal(result.rating, 50)
  assert.equal(result.count, 0)
  assert.equal(result.mark, 'none')
})

test('playerRating ignores unusable games', () => {
  const result = playerRating([game({ mode: 'CLASSIC' })], 'p0')
  assert.equal(result.count, 0)
  assert.equal(result.mark, 'none')
})

test('playerRating shrinks a short history toward 50', () => {
  const games = [1, 2, 3].map(created => scoredGame(created, true))
  const single = gameScore(games[0], 'p0').score
  const result = playerRating(games, 'p0')
  assert.equal(result.count, 3)
  assert.equal(result.mark, 'few')
  assert.ok(Math.abs(result.rating - (3 * single + 2 * 50) / 5) < 1e-9)
})

test('playerRating keeps the newest 50 games', () => {
  const games = Array.from({ length: 60 }, (_, i) => scoredGame(i, true))
  const result = playerRating(games, 'p0')
  assert.equal(result.count, 50)
  assert.equal(result.mark, null)
})

test('playerRating weighs newer games more', () => {
  const games = [scoredGame(100, true)]
  for (let i = 0; i < 9; i++) games.push(scoredGame(i, false))
  const win = gameScore(games[0], 'p0').score
  const loss = gameScore(games[1], 'p0').score
  const plainMean = (win + 9 * loss) / 10
  const result = playerRating(games, 'p0')
  assert.ok(result.rating > plainMean)
  assert.ok(result.rating < win)
})

test('playerRating returns weighted item averages', () => {
  const games = Array.from({ length: 6 }, (_, i) => scoredGame(i, true))
  const result = playerRating(games, 'p0')
  assert.ok(Math.abs(result.items.win - 100) < 1e-9)
  assert.ok(Math.abs(result.items.damage - 50) < 1e-9)
})

test('playerRating totals kills, deaths, assists and counts champions over the scored games', () => {
  const games = [
    game({ created: 3, players: { 0: { kills: 10, deaths: 2, assists: 4, championId: 11 } } }),
    game({ created: 2, players: { 0: { kills: 1, deaths: 3, assists: 5, championId: 11 } } }),
    game({ created: 1, players: { 0: { kills: 0, deaths: 0, assists: 1, championId: 22 } } }),
    game({ mode: 'CLASSIC', created: 4, players: { 0: { kills: 99, deaths: 99, assists: 99, championId: 33 } } })
  ]
  const result = playerRating(games, 'p0')
  assert.deepEqual(result.kda, { kills: 11, deaths: 5, assists: 10, games: 3 })
  assert.deepEqual(result.champions, { 11: 2, 22: 1 })
})

test('playerRating counts games and wins per champion, newest game index as last', () => {
  const games = [
    game({ created: 3, win: true, players: { 0: { championId: 11 } } }),
    game({ created: 2, win: false, players: { 0: { championId: 22 } } }),
    game({ created: 1, win: true, players: { 0: { championId: 11 } } })
  ]
  assert.deepEqual(playerRating(games, 'p0').championStats, {
    11: { games: 2, wins: 2, last: 0 },
    22: { games: 1, wins: 0, last: 1 }
  })
})

test('playerRating without games has empty kda and champions', () => {
  const result = playerRating([], 'p0')
  assert.deepEqual(result.kda, { kills: 0, deaths: 0, assists: 0, games: 0 })
  assert.deepEqual(result.champions, {})
  assert.deepEqual(result.championStats, {})
})

test('kdaRatio: (kills + assists) / max(1, deaths), null without games', () => {
  assert.equal(kdaRatio({ kills: 11, deaths: 5, assists: 10, games: 3 }), 4.2)
  assert.equal(kdaRatio({ kills: 4, deaths: 0, assists: 2, games: 1 }), 6)
  assert.equal(kdaRatio({ kills: 0, deaths: 0, assists: 0, games: 0 }), null)
  assert.equal(kdaRatio(undefined), null)
})

test('playerRating counts matchmade games and wins with each teammate', () => {
  const games = [
    game({ created: 4, win: true }),
    game({ created: 3, win: false, players: { 1: { puuid: 'p6' }, 6: { puuid: 'p1' } } }),
    // Custom games (in-house matches) do not count, nor games without a type.
    game({ created: 2, win: true, type: 'CUSTOM_GAME' }),
    game({ created: 1, win: true, type: null }),
    game({ mode: 'CLASSIC', created: 5, win: true })
  ]
  const mates = playerRating(games, 'p0').mates
  assert.deepEqual(mates.p1, { games: 1, wins: 1 })
  assert.deepEqual(mates.p6, { games: 1, wins: 0 })
  assert.deepEqual(mates.p2, { games: 2, wins: 1 })
  assert.equal(mates.p0, undefined)
  assert.equal(mates.p5, undefined)
  assert.deepEqual(playerRating([], 'p0').mates, {})
})

test('ratingTone: 65 and up is high, under 50 is low', () => {
  assert.equal(ratingTone(65), 'high')
  assert.equal(ratingTone(64.9), 'mid')
  assert.equal(ratingTone(50), 'mid')
  assert.equal(ratingTone(49.9), 'low')
})
