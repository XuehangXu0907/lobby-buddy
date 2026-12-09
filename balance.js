// Pure team balancing for the room shuffle plugin: seat arithmetic and a
// rating-balanced split. Must not touch window, document or fetch.

import { NEUTRAL } from './rating.js'

// Blue human counts a split can use, ascending. Bots stay where they are, so
// each side gets as many players as evens out the team sizes, bots included,
// without going past the seats the bots leave free. With an odd total either
// side may get the extra seat, which gives up to two options.
export function blueCountOptions(humans, seats = {}) {
  const botsBlue = (seats.bots && seats.bots.blue) || 0
  const botsRed = (seats.bots && seats.bots.red) || 0
  const teamSize = seats.teamSize || Infinity
  const total = humans + botsBlue + botsRed
  const half = Math.floor(total / 2)
  const most = Math.min(humans, Math.max(0, teamSize - botsBlue))
  const least = Math.max(0, humans - Math.max(0, teamSize - botsRed))
  const countFor = blueTotal => Math.min(most, Math.max(least, blueTotal - botsBlue))
  const counts = total % 2 === 1 ? [countFor(half), countFor(half + 1)] : [countFor(half)]
  return [...new Set(counts)].sort((a, b) => a - b)
}

// Every way to choose `count` indices out of `size`, as index arrays.
export function combinations(size, count) {
  const found = []
  const chosen = []
  const walk = start => {
    if (chosen.length === count) {
      found.push([...chosen])
      return
    }
    for (let i = start; i <= size - (count - chosen.length); i++) {
      chosen.push(i)
      walk(i + 1)
      chosen.pop()
    }
  }
  walk(0)
  return found
}

// Splits the players so both sides have nearly equal rating totals (bots count
// as NEUTRAL). Any split within `tolerance` of the best gap may be picked, so
// repeated shuffles differ. Uses exactly one random() call.
export function balancedSplit(puuids, ratingOf, random, seats = {}, tolerance = 5) {
  const ids = [...puuids]
  if (ids.length === 0) return { blue: [], red: [], gap: 0 }
  const botsBlue = (seats.bots && seats.bots.blue) || 0
  const botsRed = (seats.bots && seats.bots.red) || 0
  const ratings = ids.map(id => ratingOf(id))
  const all = ratings.reduce((a, b) => a + b, 0)
  const candidates = []
  for (const count of blueCountOptions(ids.length, seats)) {
    for (const picked of combinations(ids.length, count)) {
      const blueSum = picked.reduce((a, i) => a + ratings[i], 0) + NEUTRAL * botsBlue
      const redSum = all - (blueSum - NEUTRAL * botsBlue) + NEUTRAL * botsRed
      candidates.push({ picked, gap: Math.abs(blueSum - redSum) })
    }
  }
  const bestGap = Math.min(...candidates.map(c => c.gap))
  const near = candidates.filter(c => c.gap <= bestGap + tolerance)
  const choice = near[Math.floor(random() * near.length)]
  const inBlue = new Set(choice.picked)
  return {
    blue: ids.filter((_, i) => inBlue.has(i)),
    red: ids.filter((_, i) => !inBlue.has(i)),
    gap: choice.gap
  }
}

export function teamAverage(ids, ratingOf) {
  if (!ids.length) return null
  return Math.round(ids.reduce((a, id) => a + ratingOf(id), 0) / ids.length)
}

// The one rule for a team's shown average (preview, chat lines, lobby team
// headers): null unless every member has a ready rating; a player with no
// games counts as their neutral rating. ratingInfo(id) is a ratings entry.
export function teamAverageOf(ids, ratingInfo) {
  if (!ids.length || typeof ratingInfo !== 'function') return null
  const ready = id => {
    const info = ratingInfo(id)
    return Boolean(info && info.state === 'ready' && info.rating)
  }
  if (!ids.every(ready)) return null
  return teamAverage(ids, id => ratingInfo(id).rating.rating)
}
