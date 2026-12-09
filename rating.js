// Pure rating logic for the Lobby Buddy plugin: scores a player from their
// recent ARAM Mayhem games. Must not touch window, document or fetch.

export const WEIGHTS = {
  damage: 0.18,
  kp: 0.22,
  taken: 0.15,
  cc: 0.15,
  protect: 0.1,
  win: 0.1,
  structures: 0.05,
  minions: 0.05
}
export const MAYHEM_MODE = 'KIWI'
export const RATING_GAMES = 50
export const HALF_LIFE_GAMES = 20
export const MIN_GAMES = 5
export const NEUTRAL = 50

const MIN_DURATION = 300
const KEYS = Object.keys(WEIGHTS)

const finite = value => typeof value === 'number' && Number.isFinite(value)

export function itemScore(value, teamAverage) {
  if (!finite(value) || !finite(teamAverage) || teamAverage <= 0) return NEUTRAL
  return Math.min(value / teamAverage, 2) * 50
}

const sum = values => values.reduce((a, b) => a + b, 0)

function protection(p) {
  if (!finite(p.totalHealsOnTeammates) || !finite(p.totalDamageShieldedOnTeammates)) return NaN
  return p.totalHealsOnTeammates + p.totalDamageShieldedOnTeammates
}

// Value of one figure for each teammate, as a function of the participant.
const FIGURES = {
  damage: p => p.totalDamageDealtToChampions,
  taken: p => p.totalDamageTaken,
  cc: p => p.timeCCingOthers,
  protect: protection,
  structures: p => p.damageDealtToBuildings,
  minions: p => p.totalMinionsKilled
}

function teamMean(team, figure) {
  const values = team.map(figure).filter(finite)
  return values.length ? sum(values) / values.length : NaN
}

function ratioScore(team, player, figure) {
  return itemScore(figure(player), teamMean(team, figure))
}

function participation(teamKills) {
  return p => (finite(p.kills) && finite(p.assists) ? (p.kills + p.assists) / teamKills : NaN)
}

function killParticipationScore(team, player) {
  const teamKills = sum(team.map(p => (finite(p.kills) ? p.kills : 0)))
  if (teamKills === 0) return NEUTRAL
  return ratioScore(team, player, participation(teamKills))
}

function isUsable(game, player) {
  return (
    game.gameMode === MAYHEM_MODE &&
    !!player &&
    !player.gameEndedInEarlySurrender &&
    !player.teamEarlySurrendered &&
    game.gameDuration >= MIN_DURATION
  )
}

export function gameScore(game, puuid) {
  const participants = (game && game.participants) || []
  const player = participants.find(p => p.puuid === puuid)
  if (!isUsable(game, player)) return null
  const team = participants.filter(p => p.teamId === player.teamId)
  const items = { kp: killParticipationScore(team, player), win: player.win ? 100 : 0 }
  for (const [key, figure] of Object.entries(FIGURES)) {
    items[key] = ratioScore(team, player, figure)
  }
  const score = sum(KEYS.map(key => items[key] * WEIGHTS[key]))
  return { score, items }
}

function shrink(mean, count) {
  return count >= MIN_GAMES ? mean : (count * mean + (MIN_GAMES - count) * NEUTRAL) / MIN_GAMES
}

// (kills + assists) / max(1, deaths) over the totals; null without games.
export function kdaRatio(kda) {
  if (!kda || !(kda.games > 0)) return null
  return (kda.kills + kda.assists) / Math.max(1, kda.deaths)
}

export function playerRating(games, puuid) {
  const played = [...(games || [])]
    .sort((a, b) => b.gameCreation - a.gameCreation)
    .map(game => ({ scored: gameScore(game, puuid), game }))
    .filter(entry => entry.scored)
    .slice(0, RATING_GAMES)
  const scored = played.map(entry => entry.scored)
  const kda = { kills: 0, deaths: 0, assists: 0, games: played.length }
  const champions = {}
  // Per champion: { games, wins, last }; last is the index of the newest game
  // on it (0 = the newest game), for ties in the lobby's champion icons.
  const championStats = {}
  // Per teammate in matchmade games (custom games are in-house matches):
  // { [puuid]: { games, wins } }, for the record with friends in the lobby.
  const mates = {}
  played.forEach(({ game }, index) => {
    const me = game.participants.find(p => p.puuid === puuid)
    if (game.gameType === 'MATCHED_GAME') {
      for (const p of game.participants) {
        if (!p.puuid || p.puuid === puuid || p.teamId !== me.teamId) continue
        const record = mates[p.puuid] || (mates[p.puuid] = { games: 0, wins: 0 })
        record.games += 1
        if (me.win === true) record.wins += 1
      }
    }
    for (const key of ['kills', 'deaths', 'assists']) if (finite(me[key])) kda[key] += me[key]
    if (me.championId !== undefined && me.championId !== null) {
      champions[me.championId] = (champions[me.championId] || 0) + 1
      const stats = championStats[me.championId] || (championStats[me.championId] = { games: 0, wins: 0, last: index })
      stats.games += 1
      if (me.win === true) stats.wins += 1
    }
  })
  const count = scored.length
  const weights = scored.map((_, i) => 0.5 ** (i / HALF_LIFE_GAMES))
  const total = sum(weights)
  const average = pick => (count ? sum(scored.map((s, i) => pick(s) * weights[i])) / total : NEUTRAL)
  const items = {}
  for (const key of KEYS) items[key] = shrink(average(s => s.items[key]), count)
  return {
    rating: shrink(average(s => s.score), count),
    count,
    items,
    kda,
    champions,
    championStats,
    mates,
    mark: count === 0 ? 'none' : count < MIN_GAMES ? 'few' : null
  }
}
