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
    autoSwitch: false,
    autoAccept: false,
    declineAfterAccept: false,
    benchNoCooldown: false
  })
  for (const key of Object.keys(SETTING_DEFAULTS)) assert.equal(settings.get(key), SETTING_DEFAULTS[key])
})

test('settings persist as one object and survive a new instance', () => {
  const store = fakeStore()
  createSettings(store).set('autoAccept', true)
  assert.equal(store.data.get('room-shuffle/settings').autoAccept, true)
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
  const settings = createSettings(fakeStore({ 'room-shuffle/settings': 'oops' }))
  assert.equal(settings.get('balance'), true)
})

test('settings onChange fires with key and value', () => {
  const settings = createSettings(fakeStore())
  const seen = []
  settings.onChange((key, value) => seen.push([key, value]))
  settings.set('benchNoCooldown', true)
  assert.deepEqual(seen, [['benchNoCooldown', true]])
})
