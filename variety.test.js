import test from 'node:test'
import assert from 'node:assert/strict'
import { pairKey, pairWeights, repeatCost, variedSplit, withSentSplits, RECENT_CUSTOM_GAMES } from './variety.js'

const ids = n => Array.from({ length: n }, (_, i) => `p${i}`)

test('only the 2 most recent games count by default', () => {
  assert.equal(RECENT_CUSTOM_GAMES, 2)
})

test('pairKey does not depend on the order', () => {
  assert.equal(pairKey('a', 'b'), pairKey('b', 'a'))
  assert.notEqual(pairKey('a', 'b'), pairKey('a', 'c'))
})

test('pairWeights decays by recency and counts pairs of both teams', () => {
  const games = [
    { at: 100, teams: [['a', 'b', 'c'], ['d', 'e']] },
    { at: 300, teams: [['a', 'b'], ['c', 'd']] },
    { at: 200, teams: [['a', 'd'], ['b', 'c']] }
  ]
  const w = pairWeights(games, 0.5)
  // Newest (300) weighs 1, then 200 weighs .5, then 100 weighs .25.
  assert.equal(w.get(pairKey('a', 'b')), 1 + 0.25)
  assert.equal(w.get(pairKey('d', 'c')), 1)
  assert.equal(w.get(pairKey('d', 'a')), 0.5)
  assert.equal(w.get(pairKey('c', 'b')), 0.5 + 0.25)
  assert.equal(w.get(pairKey('e', 'd')), 0.25)
  assert.equal(w.get(pairKey('a', 'e')), undefined)
  assert.equal(pairWeights(games).get(pairKey('d', 'a')), 0.7)
  assert.equal(pairWeights([]).size, 0)
  assert.equal(pairWeights(undefined).size, 0)
})

test('repeatCost sums the weights of same-team pairs only', () => {
  const w = pairWeights([{ at: 1, teams: [['a', 'b'], ['c', 'd']] }])
  assert.equal(repeatCost(['a', 'b'], ['c', 'd'], w), 2)
  assert.equal(repeatCost(['a', 'c'], ['b', 'd'], w), 0)
  assert.equal(repeatCost(['a', 'b', 'c'], ['d'], w), 1)
  assert.equal(repeatCost(['a', 'b'], ['c', 'd'], new Map()), 0)
})

test('withSentSplits adds only splits newer than the newest game and keeps the newest two', () => {
  const games = [{ at: 10, teams: [] }, { at: 20, teams: [] }]
  const sent = [{ at: 15, teams: [] }, { at: 30, teams: [] }]
  assert.deepEqual(withSentSplits(games, sent).map(g => g.at), [30, 20])
  assert.deepEqual(withSentSplits(games, []).map(g => g.at), [20, 10])
  assert.deepEqual(withSentSplits([], sent).map(g => g.at), [30, 15])
  assert.deepEqual(withSentSplits(games, sent, 5).map(g => g.at), [30, 20, 10])
})

test('without history a balanced split is any near-best split', () => {
  const list = ids(10)
  const ratingOf = id => 90 - Number(id.slice(1)) * 8
  const seen = new Set()
  for (let i = 0; i < 40; i++) {
    const r = variedSplit(list, ratingOf, new Map(), () => i / 40, {}, { balance: true })
    assert.equal(r.blue.length, 5)
    assert.equal(r.repeat, 0)
    seen.add(r.blue.join())
  }
  assert.ok(seen.size > 1)
})

test('balanced splits stay within the tolerance of the best gap', () => {
  const list = ids(8)
  const ratingOf = id => 20 + Number(id.slice(1)) * 9
  const best = variedSplit(list, ratingOf, new Map(), () => 0, {}, { balance: true, tolerance: 0 }).gap
  for (const tolerance of [0, 10]) {
    for (let i = 0; i < 30; i++) {
      const r = variedSplit(list, ratingOf, new Map(), () => i / 30, {}, { balance: true, tolerance })
      assert.ok(r.gap <= best + tolerance, `gap ${r.gap} best ${best}`)
    }
  }
})

test('it picks the least repeated split among the balanced ones', () => {
  // Everyone is equal, so every 2/2 split is balanced; last time ab and cd were together.
  const w = pairWeights([{ at: 1, teams: [['a', 'b'], ['c', 'd']] }])
  for (let i = 0; i < 20; i++) {
    const r = variedSplit(['a', 'b', 'c', 'd'], () => 50, w, () => i / 20, {}, { balance: true })
    assert.equal(r.repeat, 0)
    assert.notEqual(new Set(r.blue).has('a'), new Set(r.blue).has('b'))
  }
})

test('strong players are still split up when history asks for it', () => {
  // a and b are far stronger than c and d: balance forces a with c or d.
  const rating = { a: 90, b: 88, c: 10, d: 12 }
  const w = pairWeights([{ at: 1, teams: [['a', 'c'], ['b', 'd']] }])
  const r = variedSplit(['a', 'b', 'c', 'd'], id => rating[id], w, () => 0.3, {}, { balance: true, tolerance: 10 })
  assert.equal(r.repeat, 0)
  assert.ok(new Set(r.blue).has('a') === new Set(r.blue).has('d'))
})

test('the tolerance keeps a repeat-free but unbalanced split out', () => {
  const rating = { a: 90, b: 90, c: 10, d: 10 }
  const w = pairWeights([{ at: 1, teams: [['a', 'c'], ['b', 'd']] }])
  const r = variedSplit(['a', 'b', 'c', 'd'], id => rating[id], w, () => 0.9, {}, { balance: true, tolerance: 10 })
  assert.equal(r.gap, 0)
  // The only unbalanced options (a with b) are out, even though they never repeated.
  assert.notEqual(new Set(r.blue).has('a'), new Set(r.blue).has('b'))
})

test('unbalanced ignores ratings and still avoids repeats', () => {
  const rating = { a: 90, b: 90, c: 10, d: 10 }
  const w = pairWeights([{ at: 1, teams: [['a', 'b'], ['c', 'd']] }])
  const seen = new Set()
  for (let i = 0; i < 40; i++) {
    const r = variedSplit(['a', 'b', 'c', 'd'], id => rating[id], w, () => i / 40, {}, { balance: false })
    assert.equal(r.repeat, 0)
    seen.add([...r.blue].sort().join())
  }
  assert.ok(seen.size > 1)
})

test('unbalanced without history is any split at random', () => {
  const seen = new Set()
  for (let i = 0; i < 100; i++) {
    const r = variedSplit(ids(4), () => 50, new Map(), () => i / 100, {}, { balance: false })
    seen.add([...r.blue].sort().join())
  }
  assert.equal(seen.size, 6, 'all 6 ways to pick 2 of 4 blue')
})

test('a mirror image costs the same', () => {
  const w = pairWeights([{ at: 1, teams: [['a', 'b'], ['c', 'd']] }, { at: 0, teams: [['a', 'c'], ['b', 'd']] }])
  assert.equal(repeatCost(['a', 'b'], ['c', 'd'], w), repeatCost(['c', 'd'], ['a', 'b'], w))
})

test('random is called once and picks by index', () => {
  let calls = 0
  variedSplit(ids(6), () => 50, new Map(), () => (calls++, 0.5), {}, { balance: true })
  assert.equal(calls, 1)
  const first = variedSplit(ids(6), () => 50, new Map(), () => 0, {}, { balance: false })
  const last = variedSplit(ids(6), () => 50, new Map(), () => 0.999999, {}, { balance: false })
  assert.notDeepEqual(first.blue, last.blue)
})

test('bots and seats follow balancedSplit: the humans fill what the bots leave', () => {
  const seats = { bots: { blue: 0, red: 2 }, teamSize: 5 }
  for (let i = 0; i < 10; i++) {
    const r = variedSplit(ids(8), () => 50, new Map(), () => i / 10, seats, { balance: false })
    assert.equal(r.blue.length, 5)
    assert.equal(r.red.length, 3)
    assert.deepEqual([...r.blue, ...r.red].sort(), ids(8).sort())
  }
  // Bots count as 50 in the gap: blue has no bot, red has two.
  const r = variedSplit(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], () => 50, new Map(), () => 0, seats, { balance: true })
  assert.equal(r.gap, 0)
})

test('odd totals allow either side to take the extra seat; no players gives an empty split', () => {
  const sizes = new Set()
  for (let i = 0; i < 40; i++) {
    sizes.add(variedSplit(ids(5), () => 50, new Map(), () => i / 40, {}, { balance: false }).blue.length)
  }
  assert.deepEqual([...sizes].sort(), [2, 3])
  assert.deepEqual(variedSplit([], () => 50, new Map(), Math.random), { blue: [], red: [], gap: 0, repeat: 0 })
})
