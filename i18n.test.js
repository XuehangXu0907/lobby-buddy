import test from 'node:test'
import assert from 'node:assert/strict'
import { pickLanguage, resolveLanguage, setLanguage, getLanguage, onLanguageChange, t } from './i18n.js'
import { buildActionState, formatChatMessages } from './index.js'
import { buildSettingsHtml } from './settings-ui.js'
import { parseTeamLine } from './autoswitch.js'

test('pickLanguage maps client locales', () => {
  for (const l of ['zh_CN', 'zh_SG', 'zh_MY']) assert.equal(pickLanguage(l), 'zh-Hans', l)
  for (const l of ['zh_TW', 'zh_HK']) assert.equal(pickLanguage(l), 'zh-Hant', l)
  for (const l of ['en_US', 'ko_KR', 'ja_JP', 'de_DE', 'pt_BR']) assert.equal(pickLanguage(l), 'en', l)
})

test('pickLanguage reads browser tags and falls back to English', () => {
  assert.equal(pickLanguage('zh-CN'), 'zh-Hans')
  assert.equal(pickLanguage('zh-TW'), 'zh-Hant')
  assert.equal(pickLanguage('zh-Hant'), 'zh-Hant')
  assert.equal(pickLanguage('en-US'), 'en')
  for (const l of ['', undefined, null, 'xx', 42]) assert.equal(pickLanguage(l), 'en')
})

test('t interpolates, falls back and tells listeners about changes', () => {
  const seen = []
  onLanguageChange(l => seen.push(l))
  setLanguage('en')
  assert.equal(getLanguage(), 'en')
  assert.equal(t('shuffleLocked', { n: 3 }), 'Shuffle 3s')
  assert.equal(t('nope'), 'nope')
  assert.equal(t('shuffleLocked'), 'Shuffle {n}s')
  setLanguage('zh-Hant')
  assert.equal(t('shuffleLocked', { n: 3 }), '隨機分隊 3s')
  setLanguage('zh-Hant')
  setLanguage('bogus')
  assert.deepEqual(seen, ['zh-Hant', 'en'])
})

test('English button text', () => {
  setLanguage('en')
  const roster = { lobbyKey: 'k', players: [{ puuid: 'a', team: 'blue', level: 1, fallbackName: '' }], spectators: [] }
  const state = buildActionState({ roster, result: null, candidate: { blue: ['a'], red: [] }, sending: false, nameOf: id => id })
  assert.deepEqual(
    [state.shuffle.label, state.remind.label],
    ['Shuffle', 'Remind']
  )
  const chinese = /[一-鿿]/
  assert.ok(![state.shuffle, state.remind].some(b => chinese.test(b.label + b.title)))
})

test('English settings labels', () => {
  setLanguage('en')
  const html = buildSettingsHtml({}, '1.2.0')
  for (const l of ['Balance by rating', 'Auto switch sides', 'Auto accept', 'Decline after accept', 'ARAM free bench swap']) {
    assert.ok(html.includes(l), l)
  }
})

test('chat lines follow the sender language and parse in every language', () => {
  const result = { blue: ['a', 'b'], red: ['c'] }
  const nameOf = id => ({ a: 'Ann#NA1', b: 'Bob#NA1', c: 'Cy#NA1' })[id]
  const expected = {
    en: ['[Team 1 avg 53] Ann、Bob', '[Team 2 avg 48] Cy'],
    'zh-Hans': ['【一队 均分53】Ann、Bob', '【二队 均分48】Cy'],
    'zh-Hant': ['【一隊 均分53】Ann、Bob', '【二隊 均分48】Cy']
  }
  for (const [language, lines] of Object.entries(expected)) {
    setLanguage(language)
    assert.deepEqual(formatChatMessages(result, nameOf, { blue: 53, red: 48 }), lines, language)
    // The reader's language does not matter.
    assert.deepEqual(parseTeamLine(lines[0]), { team: 'blue', names: ['Ann', 'Bob'] })
    assert.deepEqual(parseTeamLine(lines[1]), { team: 'red', names: ['Cy'] })
  }
  setLanguage('en')
  assert.deepEqual(formatChatMessages(result, nameOf), ['[Team 1] Ann、Bob', '[Team 2] Cy'])
})

test('English toast and note strings exist', () => {
  setLanguage('en')
  assert.equal(t('toastSendFailed', { reason: 500 }), 'Send failed: 500')
  assert.equal(t('previewNote', { n: 2 }), 'Avoided teammates from the last 2 custom games')
  assert.equal(t('previewTitle'), 'previewTitle', 'the box has no title line')
  assert.equal(t('previewAvg', { n: 52 }), 'avg 52')
  assert.equal(t('unknownPlayer'), 'Unknown player')
})

test('resolveLanguage: a chosen language wins, auto and unknown follow the client', () => {
  assert.equal(resolveLanguage('en', 'zh-Hans'), 'en')
  assert.equal(resolveLanguage('zh-Hant', 'en'), 'zh-Hant')
  assert.equal(resolveLanguage('auto', 'zh-Hans'), 'zh-Hans')
  assert.equal(resolveLanguage('fr', 'zh-Hant'), 'zh-Hant')
})

test('team average label', () => {
  const seen = {}
  for (const l of ['en', 'zh-Hans', 'zh-Hant']) {
    setLanguage(l)
    seen[l] = t('teamAvg')
  }
  setLanguage('en')
  assert.deepEqual(seen, { en: 'AVG', 'zh-Hans': '均分', 'zh-Hant': '均分' })
})
