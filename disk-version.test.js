import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readVersion, diskVersion, startDiskWatch, DISK_CHECK_MS, DISK_FIRST_MS, DISK_KEY } from './disk-version.js'

function quiet(fn) {
  const warn = console.warn
  console.warn = () => {}
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      console.warn = warn
    })
}

function textFetch(bodies, calls = []) {
  return async (url, init) => {
    calls.push([url, init])
    const body = bodies.shift()
    if (body instanceof Error) throw body
    if (body === 404) return { ok: false, status: 404, text: async () => '' }
    return { ok: true, status: 200, text: async () => body }
  }
}

const js = v => `import x from './y.js'\nexport const VERSION = '${v}'\n`

test('constants match the design', () => {
  assert.equal(DISK_CHECK_MS, 10 * 60 * 1000)
  assert.equal(DISK_FIRST_MS, 5000)
  assert.equal(DISK_KEY, 'lobby-buddy/disk-check')
})

test('readVersion reads the real index.js and agrees with version.json', () => {
  const source = readFileSync(new URL('./index.js', import.meta.url), 'utf8')
  const manifest = JSON.parse(readFileSync(new URL('./version.json', import.meta.url), 'utf8'))
  assert.equal(readVersion(source), manifest.version)
})

test('readVersion is null for junk', () => {
  assert.equal(readVersion('export const VERSION = "1.2.3"'), null)
  assert.equal(readVersion('nothing here'), null)
  assert.equal(readVersion(undefined), null)
})

test('diskVersion fetches the url itself without the cache', async () => {
  const calls = []
  const v = await diskVersion({ fetchFn: textFetch([js('1.5.3')], calls), url: 'https://plugins/lobby-buddy/index.js' })
  assert.equal(v, '1.5.3')
  assert.deepEqual(calls, [['https://plugins/lobby-buddy/index.js', { cache: 'no-store' }]])
})

test('diskVersion is null when the fetch fails or is refused', () =>
  quiet(async () => {
    assert.equal(await diskVersion({ fetchFn: textFetch([404]), url: 'u' }), null)
    assert.equal(await diskVersion({ fetchFn: textFetch([new Error('net')]), url: 'u' }), null)
  }))

function watch(bodies, { current = '1.5.2' } = {}) {
  const timers = []
  const told = []
  const writes = []
  startDiskWatch({
    fetchFn: textFetch(bodies),
    url: 'u',
    current,
    onNewer: v => told.push(v),
    store: { set: (k, v) => writes.push([k, v]) },
    setTimeoutFn: (fn, ms) => timers.push([fn, ms])
  })
  const tick = async () => {
    const [fn] = timers.shift()
    await fn()
  }
  return { timers, told, writes, tick }
}

test('startDiskWatch checks after 5 s, then every 10 minutes', async () => {
  const w = watch([js('1.5.2'), js('1.5.2')])
  assert.deepEqual(w.timers.map(t => t[1]), [DISK_FIRST_MS])
  await w.tick()
  assert.deepEqual(w.timers.map(t => t[1]), [DISK_CHECK_MS])
  await w.tick()
  assert.deepEqual(w.timers.map(t => t[1]), [DISK_CHECK_MS])
})

test('startDiskWatch tells each newer version once, never an equal or older one', () =>
  quiet(async () => {
    const w = watch([js('1.5.2'), js('1.5.1'), js('1.5.3'), js('1.5.3'), js('1.5.4'), js('1.5.3')])
    for (let i = 0; i < 6; i++) await w.tick()
    assert.deepEqual(w.told, ['1.5.3', '1.5.4'])
  }))

test('startDiskWatch stores {version, ok} only when it changes', () =>
  quiet(async () => {
    const w = watch([js('1.5.2'), js('1.5.2'), 404, new Error('net'), js('1.5.3')])
    for (let i = 0; i < 5; i++) await w.tick()
    assert.deepEqual(w.writes, [
      [DISK_KEY, { version: '1.5.2', ok: true }],
      [DISK_KEY, { version: null, ok: false }],
      [DISK_KEY, { version: '1.5.3', ok: true }]
    ])
  }))

test('startDiskWatch keeps going when onNewer or the store throws', () =>
  quiet(async () => {
    const timers = []
    startDiskWatch({
      fetchFn: textFetch([js('1.5.3')]),
      url: 'u',
      current: '1.5.2',
      onNewer: () => {
        throw new Error('toast')
      },
      store: {
        set: () => {
          throw new Error('store')
        }
      },
      setTimeoutFn: (fn, ms) => timers.push([fn, ms])
    })
    await timers.shift()[0]()
    assert.deepEqual(timers.map(t => t[1]), [DISK_CHECK_MS])
  }))

test('startDiskWatch timers never keep the process alive (unref)', () =>
  quiet(async () => {
    const unrefs = []
    const timers = []
    startDiskWatch({
      fetchFn: textFetch([js('1.5.2')]),
      url: 'u',
      current: '1.5.2',
      onNewer: () => {},
      setTimeoutFn: (fn, ms) => {
        timers.push(fn)
        return { unref: () => unrefs.push(ms) }
      }
    })
    await timers.shift()()
    assert.deepEqual(unrefs, [DISK_FIRST_MS, DISK_CHECK_MS])
  }))
