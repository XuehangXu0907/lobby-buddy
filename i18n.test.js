import test from 'node:test'
import assert from 'node:assert/strict'
import { pickLanguage, resolveLanguage, setLanguage, getLanguage, onLanguageChange, t, missingKeys, LANGUAGES } from './i18n.js'
import { buildActionState, formatChatMessages } from './index.js'
import { buildSettingsHtml } from './settings-ui.js'
import { parseTeamLine } from './autoswitch.js'

test('pickLanguage maps client locales', () => {
  for (const l of ['zh_CN', 'zh_SG', 'zh_MY']) assert.equal(pickLanguage(l), 'zh-Hans', l)
  for (const l of ['zh_TW', 'zh_HK']) assert.equal(pickLanguage(l), 'zh-Hant', l)
  assert.equal(pickLanguage('ko_KR'), 'ko')
  for (const l of ['en_US', 'ja_JP', 'de_DE', 'pt_BR']) assert.equal(pickLanguage(l), 'en', l)
})

test('pickLanguage reads browser tags and falls back to English', () => {
  assert.equal(pickLanguage('zh-CN'), 'zh-Hans')
  assert.equal(pickLanguage('zh-TW'), 'zh-Hant')
  assert.equal(pickLanguage('zh-Hant'), 'zh-Hant')
  assert.equal(pickLanguage('en-US'), 'en')
  assert.equal(pickLanguage('ko-KR'), 'ko')
  assert.equal(pickLanguage('ko'), 'ko')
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
    en: ['[Team 1] 1. Ann 2. Bob', '[Team 2] 1. Cy'],
    'zh-Hans': ['【一队】1. Ann 2. Bob', '【二队】1. Cy'],
    'zh-Hant': ['【一隊】1. Ann 2. Bob', '【二隊】1. Cy'],
    ko: ['[1팀] 1. Ann 2. Bob', '[2팀] 1. Cy']
  }
  for (const [language, lines] of Object.entries(expected)) {
    setLanguage(language)
    assert.deepEqual(formatChatMessages(result, nameOf), lines, language)
    // The reader's language does not matter.
    assert.deepEqual(parseTeamLine(lines[0]), { team: 'blue', names: ['Ann', 'Bob'] })
    assert.deepEqual(parseTeamLine(lines[1]), { team: 'red', names: ['Cy'] })
  }
  setLanguage('en')
  assert.deepEqual(formatChatMessages(result, nameOf), ['[Team 1] 1. Ann 2. Bob', '[Team 2] 1. Cy'])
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
  assert.equal(resolveLanguage('ko', 'en'), 'ko')
  assert.equal(resolveLanguage('auto', 'ko'), 'ko')
})

test('team average label', () => {
  const seen = {}
  for (const l of ['en', 'zh-Hans', 'zh-Hant', 'ko']) {
    setLanguage(l)
    seen[l] = t('teamAvg')
  }
  setLanguage('en')
  assert.deepEqual(seen, { en: 'AVG', 'zh-Hans': '均分', 'zh-Hant': '均分', ko: '평균' })
})

test('Korean has its own text for every key', () => {
  assert.deepEqual(LANGUAGES, ['en', 'zh-Hans', 'zh-Hant', 'ko'])
  assert.deepEqual(missingKeys('ko'), [])
  setLanguage('ko')
  try {
    assert.equal(t('shuffle'), '팀 섞기')
    assert.equal(t('wrongTeam'), '잘못된 팀')
    assert.equal(t('wrongTeamTitle', { team: t('team1') }), '1팀으로 가야 해요')
    assert.equal(t('settingsTitle'), 'Lobby Buddy 설정')
  } finally {
    setLanguage('en')
  }
})

test('the reminder line joins moves the way each language writes lists', () => {
  setLanguage('ko')
  try {
    assert.equal(
      t('reminderLine', { moves: ['Ann → 1팀', 'Bob → 2팀'].join(t('reminderSep')) }),
      '팀을 옮겨 주세요: Ann → 1팀, Bob → 2팀'
    )
  } finally {
    setLanguage('en')
  }
  assert.equal(t('reminderSep'), '、')
})
