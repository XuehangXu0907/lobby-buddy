import test from 'node:test'
import assert from 'node:assert/strict'
import {
  fallbackSpot,
  inviteSpot,
  topBarSpot,
  chooseSpot,
  buildSettingsHtml,
  startSettingsButton,
  BUTTON_ID,
  POPOVER_ID,
  BUTTON_POSITION_KEY,
  FLAT_CLASS
} from './settings-ui.js'
import { createSettings } from './settings.js'
import { setLanguage } from './i18n.js'

setLanguage('zh-Hans')

const values = {
  balance: true,
  autoSwitch: false,
  autoAccept: true,
  declineAfterAccept: false,
  benchNoCooldown: false
}

const view = { width: 1280, height: 720 }

test('chooseSpot: a saved spot wins and is clamped', () => {
  assert.deepEqual(chooseSpot({ saved: { left: 5000, top: 40 }, view, size: 24 }), { left: 1256, top: 40 })
})

test('chooseSpot: without a saved spot it is the left-edge mid-height spot', () => {
  assert.deepEqual(chooseSpot({ saved: null, view, size: 24 }), { left: 0, top: 348 })
})

test('fallbackSpot sits at the left edge at mid-height', () => {
  assert.deepEqual(fallbackSpot({ width: 1280, height: 720 }, 24), { left: 0, top: 348 })
})

test('buildSettingsHtml lists five checkboxes in order with labels', () => {
  const html = buildSettingsHtml(values, '1.2.0')
  const keys = [...html.matchAll(/<input type="checkbox" data-key="(\w+)"/g)].map(m => m[1])
  assert.deepEqual(keys, ['balance', 'autoSwitch', 'autoAccept', 'declineAfterAccept', 'benchNoCooldown'])
  const labels = ['按评分平衡两队', '自动换边', '自动接受对局', '接受后还能拒绝', '大乱斗秒换英雄']
  let at = -1
  for (const label of labels) {
    const i = html.indexOf(label)
    assert.ok(i > at, label)
    at = i
  }
})

test('buildSettingsHtml marks checked boxes from the values', () => {
  const html = buildSettingsHtml(values, '1.2.0')
  const inputs = html.match(/<input[^>]*>/g)
  assert.equal(inputs.length, 5)
  const checked = inputs.map(i => /\schecked\b/.test(i))
  assert.deepEqual(checked, [true, false, true, false, false])
})

test('buildSettingsHtml shows an escaped version line', () => {
  assert.ok(buildSettingsHtml(values, '1.2.0').includes('v1.2.0'))
  const html = buildSettingsHtml(values, '<b>x</b>')
  assert.ok(!html.includes('<b>x</b>'))
  assert.ok(html.includes('v&lt;b&gt;x&lt;/b&gt;'))
})

// --- glue: startSettingsButton against a fake client whose top bar comes and goes

function fakeNode() {
  const node = {
    id: '',
    isConnected: false,
    parent: null,
    ownerDocument: null,
    stops: [],
    rect: { left: 0, top: 0, width: 0, height: 0 },
    computed: { visibility: 'visible', display: 'block' },
    listeners: {},
    children: [],
    styleWrites: 0,
    classes: new Set(),
    classWrites: 0,
    classList: {
      contains: name => node.classes.has(name),
      toggle(name, on) {
        node.classWrites++
        if (on) node.classes.add(name)
        else node.classes.delete(name)
      }
    },
    addEventListener(type, fn) {
      ;(node.listeners[type] = node.listeners[type] || []).push(fn)
    },
    appendChild(child) {
      if (child.parent) child.parent.children = child.parent.children.filter(c => c !== child)
      node.children.push(child)
      child.parent = node
      child.isConnected = true
      return child
    },
    remove() {
      if (node.parent) node.parent.children = node.parent.children.filter(c => c !== node)
      node.parent = null
      node.isConnected = false
    },
    querySelectorAll: () => [],
    getBoundingClientRect() {
      const r = node.rect
      return { ...r, right: r.left + r.width, bottom: r.top + r.height }
    }
  }
  node.style = new Proxy({}, {
    set(target, key, value) {
      target[key] = value
      node.styleWrites += 1
      return true
    }
  })
  return node
}

const TOP_ICON_RECT = { left: 729, top: 30, width: 24, height: 24 }
const TOP_SPOT = { left: 677, top: 26 }
const NORMAL_RECT = { left: 918, top: 94, width: 123, height: 29 }
const INVITE_RECT = { left: 743, top: 104, width: 278, height: 32 }

// invite: { rect, hit } adds the custom lobby's INVITE row. hit says what is at
// the row's centre: 'invite' (default), 'client' (another screen), 'popover'.
function fakeClient({ saved, invite, normal, topBar, onPlace, settings } = {}) {
  const lobby = { present: false, rect: INVITE_RECT, hit: 'invite', hasPoint: true }
  if (invite) Object.assign(lobby, invite, { present: true })
  const normalLobby = { present: false, rect: NORMAL_RECT, hit: 'invite' }
  if (normal) Object.assign(normalLobby, normal, { present: true })
  const bar = { present: false, rect: TOP_ICON_RECT, hit: 'bar', withIcon: true }
  if (topBar) Object.assign(bar, topBar, { present: true })
  const body = fakeNode()
  const head = fakeNode()
  const queried = []
  const inviteButton = { closest: () => null }
  const container = {
    getBoundingClientRect() {
      const r = lobby.rect
      return { ...r, right: r.left + r.width, bottom: r.top + r.height }
    },
    contains: el => el === inviteButton
  }
  const normalContainer = {
    getBoundingClientRect() {
      const r = normalLobby.rect
      return { ...r, right: r.left + r.width, bottom: r.top + r.height }
    },
    contains: el => el === inviteButton
  }
  const barIcon = {
    getBoundingClientRect() {
      const r = bar.rect
      return { ...r, right: r.left + r.width, bottom: r.top + r.height }
    }
  }
  const barItem = {
    getBoundingClientRect: () => ({ left: 717, top: 2, width: 48, height: 79, right: 765, bottom: 81 }),
    querySelector: sel => (bar.withIcon && sel === '.menu-item-icon-wrapper' ? barIcon : null),
    contains: el => el === barButton
  }
  const barButton = { closest: () => null }
  const doc = {
    head,
    body,
    listeners: {},
    querySelectorAll: selector => {
      const id = /^\[id="(.*)"\]$/.exec(selector)[1]
      return [...head.children, ...body.children].filter(c => c.id === id)
    },
    createElement: () => {
      const n = fakeNode()
      n.ownerDocument = doc
      n.getBoundingClientRect = () => {
        const left = parseFloat(n.style.left) || 0
        const top = parseFloat(n.style.top) || 0
        return { left, top, width: 24, height: 24, right: left + 24, bottom: top + 24 }
      }
      return n
    },
    querySelector: selector => {
      queried.push(selector)
      if (lobby.present && selector === '.custom-lobby-show .custom-game-invite-button-container') return container
      if (normalLobby.present && selector === '.parties-view .lobby-header-buttons-container') return normalContainer
      if (bar.present && selector === '.right-nav-menu lol-uikit-navigation-item') return barItem
      return null
    },
    elementFromPoint: (x, y) => {
      const b = bar.rect
      if (bar.present && x >= b.left && x <= b.left + b.width && y >= b.top && y <= b.top + b.height) {
        if (bar.hit === 'bar') return barButton
        if (bar.hit === 'popover') return { closest: sel => (sel.includes('#room-shuffle-settings-pop') ? {} : null) }
        return { closest: () => null }
      }
      const r = normalLobby.rect
      const inNormal = normalLobby.present && x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height
      const hit = inNormal ? normalLobby.hit : lobby.hit
      if (hit === 'invite') return inviteButton
      if (hit === 'popover') return { closest: sel => (sel.includes('#room-shuffle-settings-pop') ? {} : null) }
      return { closest: () => null }
    },
    captureTypes: [],
    addEventListener(type, fn, capture) {
      if (capture === true) doc.captureTypes.push(type)
      ;(doc.listeners[type] = doc.listeners[type] || []).push(fn)
    }
  }
  const intervals = new Map()
  let nextId = 1
  const store = new Map(saved ? [[BUTTON_POSITION_KEY, saved]] : [])
  const win = {
    innerWidth: 1280,
    innerHeight: 720,
    listeners: {},
    addEventListener(type, fn) {
      ;(win.listeners[type] = win.listeners[type] || []).push(fn)
    },
    setInterval(fn, ms) {
      const id = nextId++
      intervals.set(id, { fn, ms })
      return id
    },
    clearInterval(id) {
      intervals.delete(id)
    },
    DataStore: { get: key => store.get(key), set: (key, value) => store.set(key, value) }
  }
  startSettingsButton({ settings: settings || createSettings(undefined), doc, win, version: '1.2.0', onPlace })
  const button = body.children.find(c => c.id === BUTTON_ID)
  return {
    doc,
    body,
    head,
    win,
    intervals,
    store,
    button,
    queried,
    lobby,
    normalLobby,
    bar,
    spot: () => ({ left: parseFloat(button.style.left), top: parseFloat(button.style.top) }),
    tick: () => [...intervals.values()].forEach(i => i.fn()),
    fire: (target, type, event) => (target.listeners[type] || []).forEach(fn => fn(event))
  }
}

const EDGE_SPOT = { left: 0, top: 344 }

test('glue: the default spot is the left edge at mid-height, with a 500 ms tick', () => {
  const f = fakeClient()
  assert.deepEqual(f.spot(), EDGE_SPOT)
  assert.deepEqual([...f.intervals.values()].map(i => i.ms), [500])
})

test('glue: a saved spot wins and is clamped to the view, also after a resize', () => {
  const f = fakeClient({ saved: { left: 5000, top: 40 } })
  assert.deepEqual(f.spot(), { left: 1248, top: 40 })
  f.win.innerWidth = 800
  f.fire(f.win, 'resize', {})
  assert.deepEqual(f.spot(), { left: 768, top: 40 })
})

test('glue: a tick that finds the same spot leaves the button alone', () => {
  const f = fakeClient()
  const writes = f.button.styleWrites
  f.tick()
  f.tick()
  assert.equal(f.button.styleWrites, writes)
})

test('glue: a tick during a drag leaves the button under the mouse; the drag saves the spot', () => {
  const f = fakeClient()
  f.fire(f.button, 'mousedown', { button: 0, clientX: 5, clientY: 350, preventDefault() {} })
  f.fire(f.win, 'mousemove', { buttons: 1, clientX: 300, clientY: 400 })
  assert.deepEqual(f.spot(), { left: 295, top: 394 })
  f.tick()
  assert.deepEqual(f.spot(), { left: 295, top: 394 })
  f.fire(f.win, 'mouseup', {})
  assert.deepEqual(f.store.get(BUTTON_POSITION_KEY), { left: 295, top: 394 })
  assert.equal(f.intervals.size, 1)
  f.tick()
  assert.deepEqual(f.spot(), { left: 295, top: 394 })
})

for (const saved of [undefined, { left: 100, top: 5 }]) {
  test(`glue: the tick re-attaches a detached button without touching the top bar (${saved ? 'saved' : 'default'} spot)`, () => {
    const f = fakeClient({ saved })
    const copy = f.doc.createElement('div')
    copy.id = BUTTON_ID
    // The client swaps the button for a dead copy with the same id.
    f.button.remove()
    f.body.appendChild(copy)
    assert.equal(f.button.isConnected, false)
    f.tick()
    assert.equal(f.button.isConnected, true)
    assert.equal(copy.isConnected, false)
    assert.deepEqual(f.body.children.filter(c => c.id === BUTTON_ID), [f.button])
    assert.deepEqual(f.spot(), saved || EDGE_SPOT)
    assert.deepEqual(
      f.queried.filter(
        q =>
          !q.includes('custom-game-invite-button-container') &&
          !q.includes('lobby-header-buttons-container') &&
          q !== '.right-nav-menu lol-uikit-navigation-item'
      ),
      [],
      'no querySelector for div.navigation-root-component or .right-nav-menu'
    )
    assert.equal(f.intervals.size, 1)
  })
}

test('glue: the tick re-attaches the style and closes a popover whose element was detached', () => {
  const f = fakeClient()
  const style = f.head.children[0]
  style.id = 'room-shuffle-settings-style'
  f.fire(f.button, 'mousedown', { button: 0, clientX: 3, clientY: 3, preventDefault() {}, stopPropagation() {} })
  f.fire(f.win, 'mouseup', {})
  const pop = f.body.children.find(c => c.id === POPOVER_ID)
  assert.ok(pop, 'popover open')
  pop.remove()
  const popCopy = f.doc.createElement('div')
  popCopy.id = POPOVER_ID
  f.body.appendChild(popCopy)
  style.remove()
  f.tick()
  assert.equal(style.isConnected, true)
  assert.equal(f.body.children.some(c => c.id === POPOVER_ID), false, 'the popover and its copy are gone')
})

test('glue: the outside-click closer listens in the capture phase', () => {
  const f = fakeClient()
  assert.ok(f.doc.captureTypes.includes('mousedown'))
})

test('glue: the popover checkboxes are gold diamonds, not the browser default', () => {
  const f = fakeClient({ saved: { left: 100, top: 5 } })
  const css = f.head.children.find(c => c.id === 'room-shuffle-settings-style').textContent
  assert.ok(css.includes('.rs-set-row input{-webkit-appearance:none;appearance:none;'))
  assert.ok(css.includes('transform:rotate(45deg)'))
  assert.ok(css.includes('input:checked{border-color:#f0e6d2;background:#c8aa6e}'))
  assert.ok(!css.includes('data:image/svg+xml'))
  assert.ok(css.includes('input:checked + span{color:#f0e6d2}'))
})

test('glue: the button holds the gold gear in a round hextech-style button', () => {
  const f = fakeClient({ saved: { left: 100, top: 5 } })
  assert.ok(f.button.innerHTML.startsWith('<svg viewBox="0 0 24 24" width="20" height="20"'))
  assert.ok(f.button.innerHTML.includes('fill="url(#rs-gear-gold)"'))
  assert.ok(!f.button.textContent)
  const css = f.head.children.find(c => c.id === 'room-shuffle-settings-style').textContent
  assert.ok(css.includes('width:32px;height:32px'))
  assert.ok(css.includes('border-radius:50%;border:2px solid #c8aa6e'))
  assert.ok(!css.includes('opacity:.55'))
})

// --- pinned left of the INVITE button in a custom lobby

test('inviteSpot: the measured lobby gives left 699, top 106', () => {
  assert.deepEqual(inviteSpot(INVITE_RECT, 28), { left: 699, top: 106 })
  assert.deepEqual(inviteSpot(INVITE_RECT, 28, 10), { left: 705, top: 106 })
})

test('inviteSpot: null for a missing or empty rect', () => {
  assert.equal(inviteSpot(null, 28), null)
  assert.equal(inviteSpot(undefined, 28), null)
  assert.equal(inviteSpot({ left: 743, top: 104, width: 0, height: 32 }, 28), null)
  assert.equal(inviteSpot({ left: 743, top: 104, width: 278, height: 0 }, 28), null)
})

const PIN_SPOT = { left: 695, top: 104 }

test('glue: in a custom lobby the button is pinned left of INVITE, over a saved spot', () => {
  const f = fakeClient({ saved: { left: 100, top: 5 }, invite: {} })
  assert.deepEqual(f.spot(), PIN_SPOT)
})

test('glue: no invite row, a zero-sized one or one covered by the client is not pinned', () => {
  assert.deepEqual(fakeClient().spot(), EDGE_SPOT)
  assert.deepEqual(fakeClient({ saved: { left: 100, top: 5 } }).spot(), { left: 100, top: 5 })
  const empty = fakeClient({ invite: { rect: { left: 743, top: 104, width: 0, height: 0 } } })
  assert.deepEqual(empty.spot(), EDGE_SPOT)
  const covered = fakeClient({ saved: { left: 100, top: 5 }, invite: { hit: 'client' } })
  assert.deepEqual(covered.spot(), { left: 100, top: 5 })
  const coveredEdge = fakeClient({ invite: { hit: 'client' } })
  assert.deepEqual(coveredEdge.spot(), EDGE_SPOT)
})

const NORMAL_SPOT = { left: 886, top: 93 }

test('inviteSpot: normal lobby buttons with gap 0 give left 890, top 95', () => {
  assert.deepEqual(inviteSpot(NORMAL_RECT, 28, 0), { left: 890, top: 95 })
})

test('glue: in a normal lobby the button is pinned left of the round buttons', () => {
  const f = fakeClient({ saved: { left: 100, top: 5 }, normal: {} })
  assert.deepEqual(f.spot(), NORMAL_SPOT)
})

test('glue: with both containers shown the custom lobby wins', () => {
  assert.deepEqual(fakeClient({ invite: {}, normal: {} }).spot(), PIN_SPOT)
})

test('glue: a hidden or covered custom container falls back to the normal one', () => {
  const covered = fakeClient({ invite: { hit: 'client' }, normal: {} })
  assert.deepEqual(covered.spot(), NORMAL_SPOT)
  const empty = fakeClient({ invite: { rect: { left: 743, top: 104, width: 0, height: 0 } }, normal: {} })
  assert.deepEqual(empty.spot(), NORMAL_SPOT)
})

test('glue: a covered normal container is not pinned', () => {
  const f = fakeClient({ saved: { left: 100, top: 5 }, normal: { hit: 'client' } })
  assert.deepEqual(f.spot(), { left: 100, top: 5 })
  assert.deepEqual(fakeClient({ normal: { hit: 'client' } }).spot(), EDGE_SPOT)
})

test('glue: our own popover over INVITE does not unpin the button', () => {
  const f = fakeClient({ invite: { hit: 'popover' } })
  assert.deepEqual(f.spot(), PIN_SPOT)
  f.tick()
  assert.deepEqual(f.spot(), PIN_SPOT)
})

test('glue: the tick unpins when the lobby goes away and pins when it appears', () => {
  const f = fakeClient({ saved: { left: 100, top: 5 } })
  assert.deepEqual(f.spot(), { left: 100, top: 5 })
  f.lobby.present = true
  f.tick()
  assert.deepEqual(f.spot(), PIN_SPOT)
  f.lobby.present = false
  f.tick()
  assert.deepEqual(f.spot(), { left: 100, top: 5 })
})

test('glue: a pinned tick and resize write styles only when the spot changes', () => {
  const f = fakeClient({ invite: {} })
  const writes = f.button.styleWrites
  f.tick()
  f.fire(f.win, 'resize', {})
  assert.equal(f.button.styleWrites, writes)
  f.lobby.rect = { ...INVITE_RECT, left: 800 }
  f.fire(f.win, 'resize', {})
  assert.deepEqual(f.spot(), { left: 752, top: 104 })
})

test('glue: a drag while pinned neither moves the button nor saves a spot', () => {
  const f = fakeClient({ invite: {} })
  f.fire(f.button, 'mousedown', { button: 0, clientX: 705, clientY: 110, preventDefault() {} })
  f.fire(f.win, 'mousemove', { buttons: 1, clientX: 300, clientY: 400 })
  assert.deepEqual(f.spot(), PIN_SPOT)
  f.fire(f.win, 'mouseup', {})
  assert.deepEqual(f.spot(), PIN_SPOT)
  assert.equal(f.store.has(BUTTON_POSITION_KEY), false)
  f.lobby.present = false
  f.tick()
  assert.deepEqual(f.spot(), EDGE_SPOT)
})

test('glue: a click while pinned still opens and closes the popover', () => {
  const f = fakeClient({ invite: {} })
  const click = () => {
    f.fire(f.button, 'mousedown', { button: 0, clientX: 705, clientY: 110, preventDefault() {} })
    f.fire(f.win, 'mouseup', {})
  }
  click()
  assert.ok(f.body.children.some(c => c.id === POPOVER_ID))
  click()
  assert.ok(!f.body.children.some(c => c.id === POPOVER_ID))
  assert.deepEqual(f.spot(), PIN_SPOT)
})

test('the settings button title follows a language change', () => {
  const c = fakeClient()
  try {
    assert.equal(c.button.title, '分队助手设置')
    setLanguage('en')
    assert.equal(c.button.title, 'Room shuffle settings')
    setLanguage('zh-Hant')
    assert.equal(c.button.title, '分隊助手設定')
  } finally {
    setLanguage('zh-Hans')
  }
})

test('topBarSpot: the measured first icon gives left 679, top 28', () => {
  assert.deepEqual(topBarSpot(TOP_ICON_RECT, 28), { left: 679, top: 28 })
  assert.equal(topBarSpot(null, 28), null)
  assert.equal(topBarSpot({ left: 729, top: 30, width: 0, height: 24 }, 28), null)
})

test('glue: with no lobby the button is pinned on the top bar and not draggable', () => {
  const f = fakeClient({ saved: { left: 100, top: 5 }, topBar: {} })
  assert.deepEqual(f.spot(), TOP_SPOT)
  f.fire(f.button, 'mousedown', { button: 0, clientX: 10, clientY: 10, preventDefault() {}, stopPropagation() {} })
  f.fire(f.doc, 'mousemove', { clientX: 300, clientY: 300 })
  f.fire(f.doc, 'mouseup', { clientX: 300, clientY: 300 })
  assert.deepEqual(f.spot(), TOP_SPOT)
  assert.deepEqual(f.store.get(BUTTON_POSITION_KEY), { left: 100, top: 5 })
})

test('glue: the top bar uses the item rect when it has no icon wrapper', () => {
  const f = fakeClient({ topBar: { withIcon: false, rect: { left: 717, top: 2, width: 48, height: 79 } } })
  assert.deepEqual(f.spot(), { left: 677, top: 26 })
})

test('glue: on the top bar the button is flat like its icons; in a lobby it is the round button', () => {
  const f = fakeClient({ topBar: {} })
  assert.ok(f.button.classes.has(FLAT_CLASS))
  const writes = f.button.classWrites
  f.tick()
  f.tick()
  assert.equal(f.button.classWrites, writes)
  assert.equal(fakeClient({ invite: {}, topBar: {} }).button.classes.has(FLAT_CLASS), false)
  assert.equal(fakeClient({ normal: {} }).button.classes.has(FLAT_CLASS), false)
  assert.equal(fakeClient({ saved: { left: 100, top: 5 } }).button.classes.has(FLAT_CLASS), false)
})

test('settings CSS: the flat look drops the disc and fills the gear with the top bar colour', () => {
  const f = fakeClient()
  const css = f.doc.head.children.find(c => c.id === 'room-shuffle-settings-style').textContent
  assert.ok(css.includes(`.${FLAT_CLASS} svg path{fill:#cdbe91`))
  assert.ok(css.includes(`.${FLAT_CLASS} svg{width:24px;height:24px}`))
  assert.ok(css.includes('background:transparent;box-shadow:none'))
})

test('glue: lobby anchors beat the top bar', () => {
  assert.deepEqual(fakeClient({ invite: {}, topBar: {} }).spot(), PIN_SPOT)
  assert.deepEqual(fakeClient({ normal: {}, topBar: {} }).spot(), NORMAL_SPOT)
})

test('glue: a hidden or covered top bar falls back to the saved spot or the edge', () => {
  const covered = fakeClient({ saved: { left: 100, top: 5 }, topBar: { hit: 'client' } })
  assert.deepEqual(covered.spot(), { left: 100, top: 5 })
  assert.deepEqual(fakeClient({ topBar: { hit: 'client' } }).spot(), EDGE_SPOT)
  const empty = fakeClient({ topBar: { rect: { left: 729, top: 30, width: 0, height: 0 } } })
  assert.deepEqual(empty.spot(), EDGE_SPOT)
})

test('glue: onPlace hears the gear spot and which anchor it is pinned at', () => {
  const places = []
  const f = fakeClient({ invite: {}, onPlace: p => places.push(p) })
  assert.deepEqual(places.at(-1), { left: 695, top: 104, size: 32, anchor: 'invite' })
  f.lobby.present = false
  f.normalLobby.present = true
  f.tick()
  assert.deepEqual(places.at(-1), { left: 918 - 0 - 32, top: 94 + Math.round((29 - 32) / 2), size: 32, anchor: 'normal' })
  f.normalLobby.present = false
  f.bar.present = true
  f.tick()
  assert.equal(places.at(-1).anchor, 'topBar')
  f.bar.present = false
  f.tick()
  assert.deepEqual(places.at(-1), { left: 0, top: 344, size: 32, anchor: null })
  const count = places.length
  f.tick()
  assert.equal(places.length, count + 1, 'every layout reports')
})

test('glue: a throwing onPlace never reaches the client', () => {
  const f = fakeClient({
    invite: {},
    onPlace: () => {
      throw new Error('boom')
    }
  })
  assert.doesNotThrow(() => f.tick())
})

test('buildSettingsHtml adds an escaped update link to the version line', () => {
  setLanguage('en')
  const plain = buildSettingsHtml(values, '1.2.0', null)
  assert.ok(plain.includes('v1.2.0</div>'))
  assert.ok(!plain.includes('available'))
  const html = buildSettingsHtml(values, '1.2.0', { latest: '1.2.1', url: 'https://example.com/a?b=1&c="2"' })
  assert.ok(html.includes('v1.2.0 · <a class="rs-set-upd" href="https://example.com/a?b=1&amp;c=&quot;2&quot;"'))
  assert.ok(html.includes('>1.2.1 available</a>'))
  setLanguage('zh-Hans')
  assert.ok(buildSettingsHtml(values, '1.2.0', { latest: '1.2.1', url: 'https://x' }).includes('>有新版本 1.2.1</a>'))
  const evil = buildSettingsHtml(values, '1.2.0', { latest: '<i>', url: 'https://x' })
  assert.ok(!evil.includes('<i>'))
})

// --- language row

test('buildSettingsHtml shows the language select with the stored value selected, in each UI language', () => {
  const want = {
    en: ['Language', 'Auto (client)'],
    'zh-Hans': ['Language', '跟随客户端'],
    'zh-Hant': ['Language', '跟隨客戶端']
  }
  try {
    for (const [lang, [label, auto]] of Object.entries(want)) {
      setLanguage(lang)
      for (const stored of ['auto', 'en', 'zh-Hans', 'zh-Hant']) {
        const html = buildSettingsHtml({ ...values, language: stored }, '1.2.0')
        assert.ok(html.indexOf('<select data-key="language">') > html.lastIndexOf('data-key="benchNoCooldown"'), lang)
        assert.ok(html.includes(`<span>${label}</span>`), lang)
        const options = [...html.matchAll(/<option value="([^"]+)"( selected)?>([^<]*)<\/option>/g)]
        assert.deepEqual(options.map(m => [m[1], m[3]]), [
          ['auto', auto], ['en', 'English'], ['zh-Hans', '简体中文'], ['zh-Hant', '繁體中文']
        ], lang)
        assert.deepEqual(options.filter(m => m[2]).map(m => m[1]), [stored], lang)
      }
    }
    // An unknown or missing stored value shows auto.
    assert.ok(buildSettingsHtml({ ...values, language: 'xx' }, '1.2.0').includes('<option value="auto" selected>'))
    assert.ok(buildSettingsHtml(values, '1.2.0').includes('<option value="auto" selected>'))
  } finally {
    setLanguage('zh-Hans')
  }
})

test('glue: the language select change is stored and relabels the open popover', () => {
  const settings = createSettings(undefined)
  const seen = []
  settings.onChange((key, value) => seen.push([key, value]))
  const f = fakeClient({ invite: {}, settings })
  f.fire(f.button, 'mousedown', { button: 0, clientX: 5, clientY: 5, preventDefault() {} })
  f.fire(f.win, 'mouseup', {})
  const pop = f.body.children.find(x => x.id === POPOVER_ID)
  assert.ok(pop.innerHTML.includes('<option value="auto" selected>'))
  try {
    f.fire(pop, 'change', { target: { dataset: { key: 'language' }, value: 'en' } })
    assert.deepEqual(seen, [['language', 'en']])
    assert.equal(settings.get('language'), 'en')
    // The plugin (index.js) switches the language on this change; here do the same.
    setLanguage('en')
    assert.ok(pop.innerHTML.includes('<span>Language</span>'))
    assert.ok(pop.innerHTML.includes('<option value="en" selected>English</option>'))
    assert.equal(f.button.title, 'Room shuffle settings')
  } finally {
    setLanguage('zh-Hans')
  }
})

test('settings CSS: the popover and its select use the client body font and a flat gold select', () => {
  const f = fakeClient({ saved: { left: 100, top: 5 } })
  const css = f.head.children.find(c => c.id === 'room-shuffle-settings-style').textContent
  const font = 'var(--font-body, "LoL Body", sans-serif)'
  assert.ok(css.includes(`#${POPOVER_ID}{position:fixed;z-index:99999;min-width:170px;padding:8px 10px;box-sizing:border-box;\n  font-family:${font};`))
  assert.ok(!css.includes('font-family:inherit'))
  assert.ok(css.includes(`${POPOVER_ID} select{height:20px;`))
  assert.ok(css.includes(`font-family:${font};font-size:12px;\n  color:#cdbe91;background:#010a13;border:1px solid #785a28;border-radius:0;`))
  assert.ok(css.includes('select:hover,#room-shuffle-settings-pop select:focus{border-color:#c8aa6e}'))
})
