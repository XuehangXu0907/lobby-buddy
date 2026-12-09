import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { acceptDelay, championIdFromIcon, startTools } from './tools.js'
import { createSettings } from './settings.js'

const PHASE = '/lol-gameflow/v1/gameflow-phase'
const READY = '/lol-matchmaking/v1/ready-check'

function fakeSocket() {
  const observers = new Map()
  return {
    observe(path, fn) {
      observers.set(path, fn)
    },
    emit(path, data, uri = path) {
      const fn = observers.get(path)
      if (fn) fn({ uri, eventType: 'Update', data })
    }
  }
}

function fakeFetch(initialPhase = 'None', failPosts = false) {
  const posts = []
  const fn = async (url, init) => {
    if (init && init.method === 'POST') {
      posts.push(url)
      return { ok: !failPosts, status: failPosts ? 500 : 204 }
    }
    return { ok: true, json: async () => initialPhase }
  }
  fn.posts = posts
  return fn
}

function emptyDoc() {
  const listeners = []
  return {
    body: {},
    listeners,
    addEventListener: (type, fn, capture) => listeners.push({ type, fn, capture }),
    querySelector: () => null,
    querySelectorAll: () => []
  }
}

function setup(values = {}, docOverride) {
  const socket = fakeSocket()
  const settings = createSettings(undefined)
  for (const [k, v] of Object.entries(values)) settings.set(k, v)
  const fetchFn = fakeFetch()
  const doc = docOverride || emptyDoc()
  startTools({ socket, settings, fetchFn, doc, random: () => 0, MutationObserverCtor: undefined })
  return { socket, settings, fetchFn, doc }
}

// Runs a test with a mocked setTimeout so throttle timers never stay real.
function timed(name, fn) {
  test(name, async () => {
    mock.timers.enable({ apis: ['setTimeout'] })
    try {
      await fn()
    } finally {
      mock.timers.reset()
    }
  })
}

const flush = () => new Promise(resolve => setImmediate(resolve))

test('acceptDelay stays between 1 s and 3 s', () => {
  assert.equal(acceptDelay(() => 0), 1000)
  assert.equal(acceptDelay(() => 0.999), 2998)
})

test('championIdFromIcon reads the id from styles and urls', () => {
  assert.equal(championIdFromIcon('url("/lol-game-data/assets/v1/champion-icons/103.png")'), 103)
  assert.equal(championIdFromIcon('/lol-game-data/assets/v1/champion-icons/7.png'), 7)
  assert.equal(championIdFromIcon('background: red'), null)
  assert.equal(championIdFromIcon(undefined), null)
})

test('auto accept posts once after the delay', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { socket, fetchFn } = setup({ autoAccept: true })
    socket.emit(PHASE, 'ReadyCheck')
    socket.emit(READY, { state: 'InProgress', playerResponse: 'None' })
    mock.timers.tick(999)
    assert.deepEqual(fetchFn.posts, [])
    mock.timers.tick(1)
    await flush()
    assert.deepEqual(fetchFn.posts, ['/lol-matchmaking/v1/ready-check/accept'])
    socket.emit(READY, { state: 'InProgress', playerResponse: 'Accepted' })
    mock.timers.tick(5000)
    await flush()
    assert.equal(fetchFn.posts.length, 1)
  } finally {
    mock.timers.reset()
  }
})

test('auto accept does nothing when the setting is off', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { socket, fetchFn } = setup({ autoAccept: false })
    socket.emit(PHASE, 'ReadyCheck')
    mock.timers.tick(5000)
    await flush()
    assert.deepEqual(fetchFn.posts, [])
  } finally {
    mock.timers.reset()
  }
})

test('auto accept skips when the player already responded', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { socket, fetchFn } = setup({ autoAccept: true })
    socket.emit(PHASE, 'ReadyCheck')
    socket.emit(READY, { state: 'InProgress', playerResponse: 'Accepted' })
    mock.timers.tick(5000)
    await flush()
    assert.deepEqual(fetchFn.posts, [])
  } finally {
    mock.timers.reset()
  }
})

test('a decline cancels auto accept until the lobby is reached', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { socket, fetchFn } = setup({ autoAccept: true })
    socket.emit(PHASE, 'ReadyCheck')
    socket.emit(READY, { state: 'InProgress', playerResponse: 'Declined' })
    mock.timers.tick(5000)
    await flush()
    assert.deepEqual(fetchFn.posts, [])
    // Still paused when a ready check shows up again before Lobby.
    socket.emit(PHASE, 'Matchmaking')
    socket.emit(PHASE, 'ReadyCheck')
    mock.timers.tick(5000)
    await flush()
    assert.deepEqual(fetchFn.posts, [])
    socket.emit(PHASE, 'Lobby')
    socket.emit(PHASE, 'ReadyCheck')
    socket.emit(READY, { state: 'InProgress', playerResponse: 'None' })
    mock.timers.tick(1000)
    await flush()
    assert.equal(fetchFn.posts.length, 1)
  } finally {
    mock.timers.reset()
  }
})

test('leaving ReadyCheck cancels the pending accept and the next one re-arms', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { socket, fetchFn } = setup({ autoAccept: true })
    socket.emit(PHASE, 'ReadyCheck')
    socket.emit(PHASE, 'Matchmaking')
    mock.timers.tick(5000)
    await flush()
    assert.deepEqual(fetchFn.posts, [])
    socket.emit(PHASE, 'ReadyCheck')
    mock.timers.tick(1000)
    await flush()
    assert.equal(fetchFn.posts.length, 1)
  } finally {
    mock.timers.reset()
  }
})

test('events for other uris are ignored', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { socket, fetchFn } = setup({ autoAccept: true })
    socket.emit(PHASE, 'ReadyCheck', PHASE + '/extra')
    mock.timers.tick(5000)
    await flush()
    assert.deepEqual(fetchFn.posts, [])
  } finally {
    mock.timers.reset()
  }
})

test('DOM tools tolerate a document without the elements', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { socket } = setup({ declineAfterAccept: true, benchNoCooldown: true })
    assert.doesNotThrow(() => {
      socket.emit(PHASE, 'ReadyCheck')
      mock.timers.tick(500)
      socket.emit(PHASE, 'ChampSelect')
      mock.timers.tick(500)
    })
  } finally {
    mock.timers.reset()
  }
})

function fakeEvent(element) {
  const event = {
    target: { closest: selector => (element && element.selector === selector ? element : null) },
    prevented: false,
    stopped: false,
    preventDefault() {
      this.prevented = true
    },
    stopPropagation() {
      this.stopped = true
    }
  }
  return event
}

function fakeElement(selector, { classes = [], style = '' } = {}) {
  return {
    selector,
    classList: { contains: c => classes.includes(c), [Symbol.iterator]: () => classes[Symbol.iterator]() },
    getAttribute: name => (name === 'style' ? style : null),
    querySelector: () => null,
    querySelectorAll: () => []
  }
}

function clickHandler(doc) {
  const entry = doc.listeners.find(l => l.type === 'click')
  assert.ok(entry, 'click listener registered')
  assert.equal(entry.capture, true)
  return entry.fn
}

const ICON = 'background-image: url("/lol-game-data/assets/v1/champion-icons/266.png")'
const BENCH = '.champion-bench-item'
const DECLINE = '.ready-check-button-decline'

timed('decline click is handled only when the setting is on and in ReadyCheck', async () => {
  const { socket, fetchFn, doc, settings } = setup({ declineAfterAccept: true })
  const click = clickHandler(doc)
  const button = fakeElement(DECLINE)

  let event = fakeEvent(button)
  click(event)
  assert.equal(event.prevented, false)
  assert.deepEqual(fetchFn.posts, [])

  socket.emit(PHASE, 'ReadyCheck')
  event = fakeEvent(button)
  click(event)
  await flush()
  assert.equal(event.prevented, true)
  assert.equal(event.stopped, true)
  assert.deepEqual(fetchFn.posts, ['/lol-matchmaking/v1/ready-check/decline'])

  settings.set('declineAfterAccept', false)
  event = fakeEvent(button)
  click(event)
  assert.equal(event.prevented, false)
  assert.equal(fetchFn.posts.length, 1)
})

timed('bench click swaps with the champion id and stops the event', async () => {
  const { socket, fetchFn, doc } = setup({ benchNoCooldown: true })
  const click = clickHandler(doc)
  socket.emit(PHASE, 'ChampSelect')
  const event = fakeEvent(fakeElement(BENCH, { style: ICON }))
  click(event)
  await flush()
  assert.equal(event.prevented, true)
  assert.equal(event.stopped, true)
  assert.deepEqual(fetchFn.posts, ['/lol-champ-select/v1/session/bench/swap/266'])
})

timed('bench click is left alone for empty, locked, id-less items, other phases and the off setting', async () => {
  const { socket, fetchFn, doc, settings } = setup({ benchNoCooldown: true })
  const click = clickHandler(doc)
  const cases = [
    fakeElement(BENCH, { classes: ['empty-bench-item'], style: ICON }),
    fakeElement(BENCH, { classes: ['locked-out'], style: ICON }),
    fakeElement(BENCH, { style: 'color: red' })
  ]
  socket.emit(PHASE, 'ChampSelect')
  for (const item of cases) {
    const event = fakeEvent(item)
    click(event)
    assert.equal(event.prevented, false)
  }
  socket.emit(PHASE, 'Lobby')
  let event = fakeEvent(fakeElement(BENCH, { style: ICON }))
  click(event)
  assert.equal(event.prevented, false)
  socket.emit(PHASE, 'ChampSelect')
  settings.set('benchNoCooldown', false)
  event = fakeEvent(fakeElement(BENCH, { style: ICON }))
  click(event)
  assert.equal(event.prevented, false)
  await flush()
  assert.deepEqual(fetchFn.posts, [])
})

timed('a failed swap only logs a warning', async () => {
  const socket = fakeSocket()
  const settings = createSettings(undefined)
  settings.set('benchNoCooldown', true)
  const fetchFn = fakeFetch('None', true)
  const doc = emptyDoc()
  startTools({ socket, settings, fetchFn, doc, MutationObserverCtor: undefined })
  const warn = mock.method(console, 'warn', () => {})
  try {
    socket.emit(PHASE, 'ChampSelect')
    clickHandler(doc)(fakeEvent(fakeElement(BENCH, { style: ICON })))
    await flush()
    assert.equal(warn.mock.callCount(), 1)
  } finally {
    warn.mock.restore()
  }
})

timed('the initial phase is fetched once', async () => {
  const socket = fakeSocket()
  const settings = createSettings(undefined)
  settings.set('benchNoCooldown', true)
  const fetchFn = fakeFetch('ChampSelect')
  const doc = emptyDoc()
  startTools({ socket, settings, fetchFn, doc, MutationObserverCtor: undefined })
  await flush()
  const event = fakeEvent(fakeElement(BENCH, { style: ICON }))
  clickHandler(doc)(event)
  await flush()
  assert.deepEqual(fetchFn.posts, ['/lol-champ-select/v1/session/bench/swap/266'])
})

// --- DOM patch behaviour, driven through a fake MutationObserver.

function fakeNode({ classes = [], attrs = {}, children = [], tags = {} } = {}) {
  const set = new Set(classes)
  const node = {
    classes: set,
    attrs: { ...attrs },
    style: {},
    children,
    classList: {
      contains: c => set.has(c),
      remove: c => set.delete(c),
      [Symbol.iterator]: () => [...set][Symbol.iterator]()
    },
    getAttribute: n => (n in node.attrs ? node.attrs[n] : null),
    removeAttribute: n => {
      delete node.attrs[n]
    },
    querySelector: () => null,
    querySelectorAll(selector) {
      const all = []
      const walk = list => list.forEach(c => (all.push(c), walk(c.children)))
      walk(children)
      if (selector === '*') return all
      return all.filter(c => c.matches === selector)
    }
  }
  return node
}

function domSetup(values, root) {
  const socket = fakeSocket()
  const settings = createSettings(undefined)
  for (const [k, v] of Object.entries(values)) settings.set(k, v)
  const doc = {
    ...emptyDoc(),
    querySelector: s => root[s] || null
  }
  let trigger = null
  class FakeObserver {
    constructor(cb) {
      trigger = cb
    }
    observe() {}
  }
  startTools({ socket, settings, fetchFn: fakeFetch(), doc, MutationObserverCtor: FakeObserver })
  return { socket, settings, trigger: () => trigger() }
}

function declineFixture() {
  const flat = fakeNode({ attrs: { disabled: '' } })
  flat.matches = 'lol-uikit-flat-button'
  const child = fakeNode({ classes: ['label-disabled', 'label'], children: [flat] })
  const button = fakeNode({ classes: ['ready-check-button-decline-disabled', 'keep'], children: [child] })
  return { button, child, flat }
}

timed('decline button is re-enabled in ReadyCheck when the setting is on', () => {
  const { button, child, flat } = declineFixture()
  const { socket, trigger } = domSetup({ declineAfterAccept: true }, { '.ready-check-button-decline': button })
  socket.emit(PHASE, 'ReadyCheck')
  mock.timers.tick(200)
  trigger()
  mock.timers.tick(200)
  assert.deepEqual([...button.classes], ['keep'])
  assert.deepEqual([...child.classes], ['label'])
  assert.equal('disabled' in flat.attrs, false)
})

timed('a decline button that is itself disabled is re-enabled too', () => {
  const { button, flat } = declineFixture()
  button.attrs.disabled = ''
  const { socket, trigger } = domSetup({ declineAfterAccept: true }, { '.ready-check-button-decline': button })
  socket.emit(PHASE, 'ReadyCheck')
  trigger()
  mock.timers.tick(200)
  assert.equal('disabled' in button.attrs, false)
  assert.equal('disabled' in flat.attrs, false)
  assert.deepEqual([...button.classes], ['keep'])
})

timed('decline button is untouched when the setting is off or the phase differs', () => {
  const { button, child, flat } = declineFixture()
  button.attrs.disabled = ''
  const off = domSetup({ declineAfterAccept: false }, { '.ready-check-button-decline': button })
  off.socket.emit(PHASE, 'ReadyCheck')
  mock.timers.tick(200)
  off.trigger()
  mock.timers.tick(200)
  const on = domSetup({ declineAfterAccept: true }, { '.ready-check-button-decline': button })
  on.socket.emit(PHASE, 'Lobby')
  on.trigger()
  mock.timers.tick(200)
  assert.deepEqual([...button.classes], ['ready-check-button-decline-disabled', 'keep'])
  assert.deepEqual([...child.classes], ['label-disabled', 'label'])
  assert.equal('disabled' in flat.attrs, true)
  assert.equal('disabled' in button.attrs, true)
})

function benchFixture() {
  const mask = fakeNode()
  mask.matches = '.cooldown-mask'
  const item = fakeNode({ classes: ['champion-bench-item', 'on-cooldown-xyz', 'on-cooldown'], children: [mask] })
  const container = fakeNode({ children: [item] })
  item.matches = '.champion-bench-item'
  return { container, item, mask }
}

timed('bench cooldown classes are removed and the mask hidden when the setting is on', () => {
  const { container, item, mask } = benchFixture()
  const { socket, trigger } = domSetup({ benchNoCooldown: true }, { '.bench-container': container })
  socket.emit(PHASE, 'ChampSelect')
  trigger()
  mock.timers.tick(200)
  assert.deepEqual([...item.classes], ['champion-bench-item'])
  assert.equal(mask.style.display, 'none')
})

timed('bench items are untouched when the setting is off', () => {
  const { container, item, mask } = benchFixture()
  const { socket, trigger } = domSetup({ benchNoCooldown: false }, { '.bench-container': container })
  socket.emit(PHASE, 'ChampSelect')
  trigger()
  mock.timers.tick(200)
  assert.equal(item.classes.size, 3)
  assert.equal(mask.style.display, undefined)
})
