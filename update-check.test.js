import test from 'node:test'
import assert from 'node:assert/strict'
import { isNewer, isUpdateStillNeeded, checkForUpdate, MANIFEST_URL, UPDATE_KEY } from './update-check.js'

const HOUR = 60 * 60 * 1000
const manifest = { version: '1.2.1', url: 'https://github.com/XuehangXu0907/lobby-buddy/releases/latest' }

function fakeStore(initial) {
  const data = new Map(initial ? [[UPDATE_KEY, initial]] : [])
  return { data, get: k => data.get(k), set: (k, v) => data.set(k, v) }
}

function okFetch(body, calls = []) {
  return async (url, init) => {
    calls.push([url, init])
    return { ok: true, status: 200, json: async () => body }
  }
}

function quiet(fn) {
  const warn = console.warn
  const warnings = []
  console.warn = (...a) => warnings.push(a)
  return fn(warnings).finally(() => {
    console.warn = warn
  })
}

const manifestBody = { version: '1.2.1', url: manifest.url }
const fresh = { latest: '1.2.1', url: manifest.url }

test('isNewer compares each part numerically', () => {
  assert.equal(isNewer('1.2.1', '1.2.0'), true)
  assert.equal(isNewer('1.10.0', '1.9.9'), true)
  assert.equal(isNewer('2.0.0', '1.99.99'), true)
  assert.equal(isNewer('1.2.0', '1.2.0'), false)
  assert.equal(isNewer('1.2.0', '1.2.1'), false)
  assert.equal(isNewer('1.9.9', '1.10.0'), false)
})

test('isNewer is false for malformed or incomplete versions', () => {
  for (const bad of ['', '1.2', '1', '1.2.x', 'v1.2.3', '1.2.3.4', null, undefined, 12, '1..2']) {
    assert.equal(isNewer(bad, '1.2.0'), false, String(bad))
    assert.equal(isNewer('9.9.9', bad), false, String(bad))
  }
})

test('checkForUpdate fetches the manifest when nothing is stored and stores it', async () => {
  const calls = []
  const store = fakeStore()
  const result = await checkForUpdate({ fetchFn: okFetch(manifestBody, calls), store, now: () => 1000, current: '1.2.0' })
  assert.deepEqual(result, fresh)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], MANIFEST_URL)
  assert.deepEqual(store.data.get(UPDATE_KEY), { at: 1000, latest: '1.2.1', url: manifest.url })
})

test('checkForUpdate reuses the stored result within 24 h without fetching', async () => {
  const calls = []
  const store = fakeStore({ at: 1000, latest: '1.2.1', url: manifest.url })
  const result = await checkForUpdate({ fetchFn: okFetch(manifestBody, calls), store, now: () => 1000 + 23 * HOUR, current: '1.2.0' })
  assert.deepEqual(result, fresh)
  assert.equal(calls.length, 0)
  // The stored answer is judged against the running version again.
  assert.equal(await checkForUpdate({ fetchFn: okFetch(manifestBody, calls), store, now: () => 2000, current: '1.2.1' }), null)
})

test('checkForUpdate fetches again after 24 h', async () => {
  const calls = []
  const store = fakeStore({ at: 1000, latest: '1.2.0', url: manifest.url })
  const result = await checkForUpdate({ fetchFn: okFetch(manifestBody, calls), store, now: () => 1000 + 24 * HOUR, current: '1.2.0' })
  assert.deepEqual(result, fresh)
  assert.equal(calls.length, 1)
  assert.equal(store.data.get(UPDATE_KEY).at, 1000 + 24 * HOUR)
})

test('checkForUpdate gives null when the manifest is not newer', async () => {
  const store = fakeStore()
  const body = { version: '1.2.0', url: manifest.url }
  assert.equal(await checkForUpdate({ fetchFn: okFetch(body), store, now: () => 1, current: '1.2.0' }), null)
  assert.equal(store.data.get(UPDATE_KEY).latest, '1.2.0', 'the answer is still stored')
})

test('checkForUpdate never throws: bad JSON, bad manifest, HTTP error, network error', async () => {
  const cases = {
    'bad json': async () => ({ ok: true, json: async () => { throw new SyntaxError('x') } }),
    'bad version': okFetch({ version: 'abc', url: manifest.url }),
    'bad url': okFetch({ version: '1.2.1', url: 'javascript:alert(1)' }),
    'not an object': okFetch('nope'),
    'http error': async () => ({ ok: false, status: 404 }),
    'network error': async () => { throw new TypeError('Failed to fetch') }
  }
  for (const [name, fetchFn] of Object.entries(cases)) {
    await quiet(async warnings => {
      const store = fakeStore()
      assert.equal(await checkForUpdate({ fetchFn, store, now: () => 1, current: '1.2.0' }), null, name)
      assert.equal(warnings.length, 1, name)
      assert.equal(warnings[0][0], '[lobby-buddy] update check failed', name)
      assert.equal(store.data.size, 0, name)
    })
  }
})

test('checkForUpdate gives up after the timeout', async () => {
  await quiet(async warnings => {
    const never = (url, init) => new Promise(() => {})
    const result = await checkForUpdate({ fetchFn: never, store: fakeStore(), now: () => 1, current: '1.2.0', timeoutMs: 20 })
    assert.equal(result, null)
    assert.equal(warnings.length, 1)
    assert.equal(warnings[0][1], 'timeout')
  })
})

test('checkForUpdate survives a failing store', async () => {
  await quiet(async () => {
    const store = {
      get: () => { throw new Error('read') },
      set: () => { throw new Error('write') }
    }
    const result = await checkForUpdate({ fetchFn: okFetch(manifestBody), store, now: () => 1, current: '1.2.0' })
    assert.deepEqual(result, fresh)
    assert.deepEqual(await checkForUpdate({ fetchFn: okFetch(manifestBody), store: undefined, now: () => 1, current: '1.2.0' }), fresh)
  })
})

test('isUpdateStillNeeded: a GitHub release already downloaded to disk needs nothing more', () => {
  const update = { latest: '1.5.3', url: 'https://x' }
  assert.equal(isUpdateStillNeeded(update, null), true)
  assert.equal(isUpdateStillNeeded(update, '1.5.3'), false)
  assert.equal(isUpdateStillNeeded(update, '1.5.4'), false)
  assert.equal(isUpdateStillNeeded(update, '1.5.2'), true)
  assert.equal(isUpdateStillNeeded(null, '1.5.2'), false)
  assert.equal(isUpdateStillNeeded({ url: 'https://x' }, null), false)
})
