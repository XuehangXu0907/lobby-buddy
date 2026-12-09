import test from 'node:test'
import assert from 'node:assert/strict'
import { balancedSplit, blueCountOptions, teamAverage } from './balance.js'

const ids = n => Array.from({ length: n }, (_, i) => `p${i}`)

function lcg(seed) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

function bruteBestGap(list, ratingOf, count) {
  const total = list.reduce((a, id) => a + ratingOf(id), 0)
  let best = Infinity
  const walk = (start, left, sum) => {
    if (left === 0) {
      best = Math.min(best, Math.abs(sum - (total - sum)))
      return
    }
    for (let i = start; i < list.length; i++) walk(i + 1, left - 1, sum + ratingOf(list[i]))
  }
  walk(0, count, 0)
  return best
}

test('ten graded players split five and five within tolerance of the best gap', () => {
  const list = ids(10)
  const ratingOf = id => 90 - Number(id.slice(1)) * 10
  const best = bruteBestGap(list, ratingOf, 5)
  for (let seed = 1; seed <= 20; seed++) {
    const result = balancedSplit(list, ratingOf, lcg(seed), {})
    assert.equal(result.blue.length, 5)
    assert.equal(result.red.length, 5)
    assert.ok(result.gap <= best + 5)
    const sum = side => side.reduce((a, id) => a + ratingOf(id), 0)
    assert.equal(result.gap, Math.abs(sum(result.blue) - sum(result.red)))
  }
})

test('equal ratings give gap 0 and more than one distinct split', () => {
  const list = ids(10)
  const seen = new Set()
  for (let i = 0; i < 1000; i++) {
    const result = balancedSplit(list, () => 50, Math.random, {})
    assert.equal(result.gap, 0)
    seen.add([...result.blue].sort().join(','))
  }
  assert.ok(seen.size > 1)
})

test('blueCountOptions follows the seat arithmetic of shuffleTeams', () => {
  assert.deepEqual(blueCountOptions(8, { bots: { blue: 0, red: 2 }, teamSize: 5 }), [5])
  assert.deepEqual(blueCountOptions(7, { bots: { blue: 1, red: 0 }, teamSize: 5 }), [3])
  assert.deepEqual(blueCountOptions(8, { bots: { blue: 0, red: 1 }, teamSize: 5 }), [4, 5])
  assert.deepEqual(blueCountOptions(9, {}), [4, 5])
})

test('two red bots leave five blue and three red among eight humans', () => {
  const result = balancedSplit(ids(8), () => 50, lcg(3), {
    bots: { blue: 0, red: 2 },
    teamSize: 5
  })
  assert.equal(result.blue.length, 5)
  assert.equal(result.red.length, 3)
})

test('bots count as neutral rating in the gap', () => {
  const result = balancedSplit(['a', 'b'], id => (id === 'a' ? 100 : 0), lcg(1), {
    bots: { blue: 0, red: 1 },
    teamSize: 5
  })
  // With NEUTRAL (50) bots the best gap is 50: rated 100 goes blue, the 0 stays
  // red or joins blue. A bot weight of 0 would give 100 instead.
  assert.equal(result.gap, 50)
  assert.ok(result.blue.includes('a'))
  assert.ok(!result.red.includes('a'))
})

test('empty list gives an empty split', () => {
  assert.deepEqual(balancedSplit([], () => 50, Math.random, {}), { blue: [], red: [], gap: 0 })
})

test('teamAverage rounds the mean and is null for an empty team', () => {
  assert.equal(teamAverage([], () => 50), null)
  assert.equal(teamAverage(['a', 'b'], id => (id === 'a' ? 10 : 15)), 13)
})
