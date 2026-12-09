// Pure teammate-variety logic for the room shuffle plugin: how often two
// players were on the same team in recent custom games, and a split that
// balances ratings while avoiding repeat teammates. Must not touch window,
// document or fetch.

import { NEUTRAL } from './rating.js'
import { blueCountOptions, combinations } from './balance.js'

// How many of the most recent custom games count (the sent splits included).
export const RECENT_CUSTOM_GAMES = 2

// Unordered pair key: the same for (a, b) and (b, a).
export function pairKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

// games: [{ at, teams: [[puuid...], [puuid...]] }] in any order. The k-th most
// recent game (k = 0 is the newest) adds decay ** k to every pair that shared
// a team. Returns Map(pairKey -> weight).
export function pairWeights(games, decay = 0.7) {
  const weights = new Map()
  const ordered = [...(games || [])].sort((a, b) => (b.at || 0) - (a.at || 0))
  ordered.forEach((game, k) => {
    const weight = decay ** k
    for (const team of (game && game.teams) || []) {
      const ids = [...new Set(team)]
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const key = pairKey(ids[i], ids[j])
          weights.set(key, (weights.get(key) || 0) + weight)
        }
      }
    }
  })
  return weights
}

// Sum of the weights of every pair that shares a team in this split.
export function repeatCost(blue, red, weights) {
  let cost = 0
  for (const team of [blue, red]) {
    for (let i = 0; i < team.length; i++) {
      for (let j = i + 1; j < team.length; j++) cost += weights.get(pairKey(team[i], team[j])) || 0
    }
  }
  return cost
}

// Past splits that count: the games read from the client plus the splits this
// plugin sent after the newest of them (they may not have been played yet);
// only the `limit` newest of all count.
export function withSentSplits(games, sent, limit = RECENT_CUSTOM_GAMES) {
  const list = [...(games || [])]
  const newest = list.reduce((m, g) => Math.max(m, g.at || 0), 0)
  for (const split of sent || []) if ((split.at || 0) > newest) list.push(split)
  return list.sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, limit)
}

const REPEAT_SLACK = 0.25

// Enumerates the splits like balancedSplit (same seat and bot rules). With
// balance, only splits within `tolerance` of the best rating gap stay; among
// those, the ones within REPEAT_SLACK of the least repeat cost are the choice,
// and one is picked with a single random() call. Without balance every split
// is a candidate for the repeat filter. Returns { blue, red, gap, repeat }.
export function variedSplit(puuids, ratingOf, weights, random, seats = {}, { balance = true, tolerance = 10 } = {}) {
  const ids = [...puuids]
  if (ids.length === 0) return { blue: [], red: [], gap: 0, repeat: 0 }
  const botsBlue = (seats.bots && seats.bots.blue) || 0
  const botsRed = (seats.bots && seats.bots.red) || 0
  const ratings = ids.map(id => ratingOf(id))
  const all = ratings.reduce((a, b) => a + b, 0)
  const candidates = []
  for (const count of blueCountOptions(ids.length, seats)) {
    for (const picked of combinations(ids.length, count)) {
      const inBlue = new Set(picked)
      const blueSum = picked.reduce((a, i) => a + ratings[i], 0) + NEUTRAL * botsBlue
      const redSum = all - (blueSum - NEUTRAL * botsBlue) + NEUTRAL * botsRed
      const blue = ids.filter((_, i) => inBlue.has(i))
      const red = ids.filter((_, i) => !inBlue.has(i))
      candidates.push({ blue, red, gap: Math.abs(blueSum - redSum), repeat: repeatCost(blue, red, weights || new Map()) })
    }
  }
  let pool = candidates
  if (balance) {
    const bestGap = Math.min(...candidates.map(c => c.gap))
    pool = candidates.filter(c => c.gap <= bestGap + tolerance)
  }
  const least = Math.min(...pool.map(c => c.repeat))
  const fresh = pool.filter(c => c.repeat <= least + REPEAT_SLACK + 1e-9)
  return fresh[Math.floor(random() * fresh.length)]
}
