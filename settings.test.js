import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { createSettings, SETTING_DEFAULTS } from './settings.js'

function fakeStore(initial = {}) {
  const data = new Map(Object.entries(initial))
  return {
    get: key => data.get(key),
    set: (key, value) => data.set(key, value),
    data
  }
}

test('settings start with the defaults', () => {
  const settings = createSettings(fakeStore())
  assert.deepEqual(SETTING_DEFAULTS, {
    balance: true,
    showRatings: true,
    autoSwitch: false,
    autoAccept: false,
    declineAfterAccept: false,
    benchNoCooldown: false,
    language: 'auto'
  })
  for (const key of Object.keys(SETTING_DEFAULTS)) assert.equal(settings.get(key), SETTING_DEFAULTS[key])
})

test('settings persist as one object and survive a new instance', () => {
  const store = fakeStore()
  createSettings(store).set('autoAccept', true)
  assert.equal(store.data.get('lobby-buddy/settings').autoAccept, true)
  const again = createSettings(store)
  assert.equal(again.get('autoAccept'), true)
  assert.equal(again.get('balance'), true)
})

test('settings work without a store', () => {
  const settings = createSettings(undefined)
  settings.set('balance', false)
  assert.equal(settings.get('balance'), false)
})

test('settings keep values in memory when the store throws', () => {
  const store = {
    get() {
      throw new Error('no get')
    },
    set() {
      throw new Error('no set')
    }
  }
  const warn = mock.method(console, 'warn', () => {})
  try {
    const settings = createSettings(store)
    assert.equal(settings.get('balance'), true)
    settings.set('balance', false)
    assert.equal(settings.get('balance'), false)
    assert.equal(warn.mock.callCount(), 2)
  } finally {
    warn.mock.restore()
  }
})

test('settings ignore garbage in the store', () => {
  const settings = createSettings(fakeStore({ 'lobby-buddy/settings': 'oops' }))
  assert.equal(settings.get('balance'), true)
})

test('settings onChange fires with key and value', () => {
  const settings = createSettings(fakeStore())
  const seen = []
  settings.onChange((key, value) => seen.push([key, value]))
  settings.set('benchNoCooldown', true)
  assert.deepEqual(seen, [['benchNoCooldown', true]])
})

test('the language setting defaults to auto and unknown stored values fall back to auto', () => {
  assert.equal(SETTING_DEFAULTS.language, 'auto')
  assert.equal(createSettings(fakeStore()).get('language'), 'auto')
  for (const bad of ['fr', 5, null, undefined, {}]) {
    const settings = createSettings(fakeStore({ 'lobby-buddy/settings': { language: bad } }))
    assert.equal(settings.get('language'), 'auto', String(bad))
  }
  for (const good of ['auto', 'en', 'zh-Hans', 'zh-Hant']) {
    assert.equal(createSettings(fakeStore({ 'lobby-buddy/settings': { language: good } })).get('language'), good)
  }
})

test('setting the language stores it; an unknown value is stored as auto', () => {
  const store = fakeStore()
  const settings = createSettings(store)
  settings.set('language', 'zh-Hant')
  assert.equal(store.data.get('lobby-buddy/settings').language, 'zh-Hant')
  settings.set('language', 'klingon')
  assert.equal(settings.get('language'), 'auto')
})

test('settings migrate from the old room-shuffle key once and leave it in place', () => {
  const old = { autoAccept: true, language: 'zh-Hans' }
  const store = fakeStore({ 'room-shuffle/settings': old })
  const settings = createSettings(store)
  assert.equal(settings.get('autoAccept'), true)
  assert.equal(settings.get('language'), 'zh-Hans')
  assert.deepEqual(store.data.get('lobby-buddy/settings'), old)
  assert.deepEqual(store.data.get('room-shuffle/settings'), old, 'the old key stays')
})

test('settings: the new key wins over the old one and a store that cannot save still migrates', () => {
  const store = fakeStore({ 'room-shuffle/settings': { autoAccept: true }, 'lobby-buddy/settings': { autoAccept: false, balance: false } })
  const settings = createSettings(store)
  assert.equal(settings.get('autoAccept'), false)
  assert.equal(settings.get('balance'), false)
  const warn = mock.method(console, 'warn', () => {})
  try {
    const data = new Map([['room-shuffle/settings', { benchNoCooldown: true }]])
    const readOnly = {
      get: key => data.get(key),
      set: () => {
        throw new Error('full')
      }
    }
    assert.equal(createSettings(readOnly).get('benchNoCooldown'), true)
  } finally {
    warn.mock.restore()
  }
})
