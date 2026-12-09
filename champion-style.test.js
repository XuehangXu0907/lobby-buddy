import test from 'node:test'
import assert from 'node:assert/strict'
import { playStyle, createChampionStyles, playerMeta, metaTitleLines } from './champion-style.js'
import { setLanguage, t } from './i18n.js'

const typeOf = table => id => table[id]

test('playStyle: thresholds at 60 % and 40 % melee', () => {
  const type = typeOf({ 1: 'melee', 2: 'ranged' })
  assert.deepEqual(playStyle({ 1: 6, 2: 4 }, type), { style: 'front', meleeShare: 0.6, known: 10 })
  assert.equal(playStyle({ 1: 4, 2: 6 }, type).style, 'ranged')
  assert.equal(playStyle({ 1: 5, 2: 5 }, type).style, 'mixed')
  assert.equal(playStyle({ 1: 59, 2: 41 }, type).style, 'mixed')
  assert.equal(playStyle({ 1: 3 }, type).style, 'front')
})

test('playStyle: unknown champions do not count; fewer than 3 known games give null', () => {
  const type = typeOf({ 1: 'melee' })
  assert.deepEqual(playStyle({ 1: 2, 9: 20 }, type), { style: null, meleeShare: 1, known: 2 })
  assert.deepEqual(playStyle({ 9: 5 }, type), { style: null, meleeShare: null, known: 0 })
  assert.equal(playStyle({ 1: 3, 9: 20 }, type).style, 'front')
  assert.equal(playStyle(undefined, type).style, null)
})

const reply = body => ({ ok: true, json: async () => body })

test('createChampionStyles reads tacticalInfo.attackType once per id', async () => {
  const calls = []
  const fetchFn = async url => {
    calls.push(url)
    return reply({ tacticalInfo: { attackType: url.includes('/1.json') ? 'melee' : 'ranged' } })
  }
  const styles = createChampionStyles({ fetchFn })
  let changes = 0
  await styles.load([1, 2, 1], () => (changes += 1))
  assert.deepEqual(calls.sort(), ['/lol-game-data/assets/v1/champions/1.json', '/lol-game-data/assets/v1/champions/2.json'])
  assert.equal(styles.get(1), 'melee')
  assert.equal(styles.get('2'), 'ranged')
  assert.equal(styles.get(3), undefined)
  assert.equal(changes, 2)
  await styles.load([1, 2])
  assert.equal(calls.length, 2)
})

test('createChampionStyles: a failed read never throws and is retried by a later load', async () => {
  let fail = true
  let calls = 0
  const fetchFn = async () => {
    calls += 1
    if (fail) throw new Error('down')
    return reply({ tacticalInfo: { attackType: 'ranged' } })
  }
  const styles = createChampionStyles({ fetchFn })
  await styles.load([5])
  assert.equal(styles.get(5), undefined)
  await styles.load([6], undefined)
  fail = false
  await styles.load([5])
  assert.equal(styles.get(5), 'ranged')
  assert.equal(calls, 3)
  const bad = createChampionStyles({ fetchFn: async () => ({ ok: false, status: 404 }) })
  await bad.load([1])
  const odd = createChampionStyles({ fetchFn: async () => reply({}) })
  await odd.load([1])
  assert.equal(odd.get(1), undefined)
})

test('createChampionStyles keeps at most the given number of reads open', async () => {
  let open = 0
  let peak = 0
  const fetchFn = async () => {
    open += 1
    peak = Math.max(peak, open)
    await new Promise(r => setTimeout(r, 1))
    open -= 1
    return reply({ tacticalInfo: { attackType: 'melee' } })
  }
  await createChampionStyles({ fetchFn, concurrency: 2 }).load([1, 2, 3, 4, 5, 6])
  assert.equal(peak, 2)
})

const info = (kda, champions) => ({ state: 'ready', rating: { rating: 55, kda, champions } })

test('playerMeta and metaTitleLines: kda with one decimal, style word, localized tooltip', () => {
  const type = typeOf({ 1: 'melee', 2: 'ranged' })
  const entry = info({ kills: 20, deaths: 10, assists: 14, games: 4 }, { 1: 3, 2: 1 })
  setLanguage('en')
  const meta = playerMeta(entry, type)
  assert.equal(meta.kda, '3.4')
  assert.deepEqual([meta.style, meta.styleText], ['front', 'Frontline'])
  assert.deepEqual(metaTitleLines(entry, type), ['KDA 5.0 / 2.5 / 3.5 (avg per game)', 'Frontline 75% · Ranged 25% (4 games)'])
  setLanguage('zh-Hans')
  assert.equal(playerMeta(entry, type).styleText, '前排')
  assert.deepEqual(metaTitleLines(entry, type), ['场均 KDA 5.0 / 2.5 / 3.5', '前排 75% · 远程 25%（4 场）'])
  setLanguage('zh-Hant')
  assert.equal(playerMeta(entry, typeOf({ 1: 'ranged', 2: 'ranged' })).styleText, '遠程')
  setLanguage('en')
  const unknown = playerMeta(entry, () => undefined)
  assert.deepEqual([unknown.kda, unknown.style, unknown.styleText], ['3.4', null, null])
  assert.deepEqual(metaTitleLines(entry, () => undefined), ['KDA 5.0 / 2.5 / 3.5 (avg per game)'])
  for (const none of [undefined, { state: 'loading' }, { state: 'ready', rating: { kda: { games: 0 }, champions: {} } }]) {
    assert.deepEqual([playerMeta(none).kda, playerMeta(none).style], [null, null])
    assert.deepEqual(metaTitleLines(none), [])
  }
})

test('style and KDA words in every language', () => {
  const want = {
    en: ['Frontline', 'Ranged', 'Mixed', 'KDA 3.4'],
    'zh-Hans': ['前排', '远程', '混合', 'KDA 3.4'],
    'zh-Hant': ['前排', '遠程', '混合', 'KDA 3.4']
  }
  for (const [lang, words] of Object.entries(want)) {
    setLanguage(lang)
    assert.deepEqual([t('styleFront'), t('styleRanged'), t('styleMixed'), t('kda', { n: '3.4' })], words, lang)
  }
  setLanguage('en')
})
