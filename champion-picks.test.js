import { test } from 'node:test'
import assert from 'node:assert/strict'
import { championPicks, pickCard, picksView, createChampionNames, iconPath } from './champion-picks.js'
import { setLanguage } from './i18n.js'

test('championPicks: most played need 2 games, ties go to more wins, then the newest', () => {
  const stats = {
    1: { games: 5, wins: 1, last: 9 },
    2: { games: 3, wins: 3, last: 4 },
    3: { games: 3, wins: 3, last: 1 },
    4: { games: 3, wins: 1, last: 0 },
    5: { games: 1, wins: 1, last: 0 }
  }
  assert.deepEqual(championPicks(stats).most.map(p => p.id), [1, 3, 2])
})

test('championPicks: best win rate needs 3 games and keeps whole percents', () => {
  const stats = {
    1: { games: 5, wins: 1, last: 9 },
    2: { games: 3, wins: 2, last: 4 },
    3: { games: 4, wins: 3, last: 1 },
    4: { games: 2, wins: 2, last: 0 },
    5: { games: 6, wins: 4, last: 2 }
  }
  const best = championPicks(stats).best
  assert.deepEqual(best.map(p => [p.id, p.rate]), [[3, 75], [5, 67], [2, 67]])
  assert.deepEqual(best[0], { id: 3, games: 4, wins: 3, rate: 75 })
})

test('championPicks: missing or odd stats give empty lists', () => {
  assert.deepEqual(championPicks(undefined), { most: [], best: [] })
  assert.deepEqual(championPicks({ x: { games: 4 }, 7: null, 8: { games: 0, wins: 0 } }), { most: [], best: [] })
  // Wins missing count as 0, last missing sorts after known ones.
  assert.deepEqual(championPicks({ 9: { games: 2 }, 10: { games: 2, wins: 0, last: 3 } }).most.map(p => p.id), [10, 9])
})

test('pickCard shows games, won / lost and the toned win rate', () => {
  setLanguage('zh-Hans')
  assert.deepEqual(pickCard({ id: 1, games: 4, wins: 3, rate: 75 }, '亚索', 50), {
    kind: 'champion',
    title: '亚索',
    sub: '近 50 场匹配',
    rows: [
      { label: '场次', value: '4', tone: null },
      { label: '胜 / 负', value: '3 / 1', tone: null },
      { label: '胜率', value: '75%', tone: 'high' }
    ]
  })
  setLanguage('en')
  assert.equal(pickCard({ id: 1, games: 2, wins: 0, rate: 0 }, undefined).title, '')
  assert.equal(pickCard({ id: 1, games: 2, wins: 0, rate: 0 }, undefined).rows[2].tone, 'low')
})

test('picksView: rows with icons and captions in the current language', () => {
  setLanguage('zh-Hans')
  const info = {
    state: 'ready',
    rating: { count: 50, mark: null, championStats: { 7: { games: 4, wins: 1, last: 2 }, 8: { games: 3, wins: 3, last: 0 } } }
  }
  const view = picksView(info, id => ({ 7: '乐芙兰', 8: '易' })[id])
  assert.deepEqual(view.rows.map(r => [r.key, r.label]), [['most', '常用'], ['best', '胜率']])
  assert.deepEqual(view.rows[0].icons.map(i => [i.id, i.caption, i.tone]), [[7, '4场', null], [8, '3场', null]])
  assert.deepEqual(view.rows[1].icons.map(i => [i.id, i.caption, i.tone]), [[8, '100%', 'high'], [7, '25%', 'low']])
  assert.equal(view.rows[0].icons[0].src, iconPath(7))
  assert.equal(view.rows[0].icons[0].card.title, '乐芙兰')
  setLanguage('en')
  assert.equal(picksView(info).rows[0].icons[0].caption, '4G')
})

test('picksView: nothing without a ready rating or any repeated champion', () => {
  assert.equal(picksView(undefined), null)
  assert.equal(picksView({ state: 'loading' }), null)
  assert.equal(picksView({ state: 'ready', rating: { mark: 'none', championStats: {} } }), null)
  assert.equal(picksView({ state: 'ready', rating: { count: 3, mark: 'few', championStats: { 1: { games: 1, wins: 1 } } } }), null)
  // Only a most played row when no champion has 3 games.
  const view = picksView({ state: 'ready', rating: { count: 9, mark: null, championStats: { 1: { games: 2, wins: 1 } } } })
  assert.deepEqual(view.rows.map(r => r.key), ['most'])
})

test('createChampionNames reads the list once and retries after a failure', async () => {
  let calls = 0
  let fail = true
  const fetchFn = async path => {
    calls += 1
    assert.equal(path, '/lol-game-data/assets/v1/champion-summary.json')
    if (fail) return { ok: false, status: 500 }
    return { ok: true, json: async () => [{ id: -1, name: 'None' }, { id: 103, name: 'Ahri', alias: 'Ahri' }, { id: 7, name: 'LeBlanc', alias: 'Leblanc' }] }
  }
  const names = createChampionNames({ fetchFn })
  assert.equal(await names.load(), false)
  assert.equal(names.get(103), undefined)
  fail = false
  const [a, b] = await Promise.all([names.load(), names.load()])
  assert.equal(a && b, true)
  assert.equal(calls, 2)
  assert.equal(names.get('103'), 'Ahri')
  assert.equal(names.get(-1), undefined)
  assert.equal(names.idOf('LEBLANC'), 7)
  assert.equal(names.idOf('ahri'), 103)
  assert.equal(names.idOf('None'), undefined)
  assert.equal(await names.load(), true)
  assert.equal(calls, 2)
})
