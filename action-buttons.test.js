import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import {
  startActionButtons,
  ACTIONS_ID,
  ACTIONS_STYLE_ID,
  BUTTON_FONT,
  GEAR_GAP,
  ROW_HEIGHT,
  TITLE_SELECTOR,
  TITLE_STYLE_ID,
  titleClampCss,
  titleRoom
} from './action-buttons.js'
import { reattach } from './index.js'

function node(tag) {
  const n = {
    tag,
    id: '',
    title: '',
    textContent: '',
    disabled: false,
    isConnected: false,
    parent: null,
    children: [],
    listeners: {},
    writes: 0,
    ownerDocument: null,
    addEventListener(type, fn) {
      ;(n.listeners[type] = n.listeners[type] || []).push(fn)
    },
    appendChild(child) {
      if (child.parent) child.parent.children = child.parent.children.filter(c => c !== child)
      n.children.push(child)
      child.parent = n
      child.isConnected = true
      return child
    },
    remove() {
      if (n.parent) n.parent.children = n.parent.children.filter(c => c !== n)
      n.parent = null
      n.isConnected = false
    }
  }
  n.style = new Proxy({}, {
    set(target, key, value) {
      target[key] = value
      n.writes += 1
      return true
    }
  })
  return n
}

function fixture({ computedFont = 'Spiegel, sans-serif', withInviteButton = true, title = null, rowLeft = NaN } = {}) {
  const inviteButton = {}
  const head = node('head')
  const body = node('body')
  const doc = {
    head,
    body,
    createElement: tag => {
      const n = node(tag)
      n.ownerDocument = doc
      return n
    },
    querySelector: selector => {
      if (selector === TITLE_SELECTOR) return title
      return withInviteButton && selector === '.custom-game-invite-button-container button' ? inviteButton : null
    },
    querySelectorAll: selector => {
      const id = /^\[id="(.*)"\]$/.exec(selector)[1]
      return [...head.children, ...body.children].filter(c => c.id === id)
    }
  }
  const win = { getComputedStyle: el => ({ fontFamily: el === inviteButton ? computedFont : '' }) }
  const actions = []
  const api = startActionButtons({ doc, win, onAction: name => actions.push(name), reattach })
  const row = body.children.find(c => c.id === ACTIONS_ID)
  row.getBoundingClientRect = () => ({ left: rowLeft })
  const click = index => {
    const button = row.children[index]
    if (button.disabled) return
    ;(button.listeners.click || []).forEach(fn => fn({}))
  }
  return { api, doc, head, body, row, actions, click }
}

const buttonsState = {
  shuffle: { label: 'Shuffle', disabled: false, title: '' },
  remind: { label: 'Remind', disabled: false, title: '' },
  find: { label: 'Search & invite', disabled: false, title: '' }
}
const gearAt = (anchor, left = 695, top = 104) => ({ left, top, size: 32, anchor })

test('the row is two buttons in order, hidden until the gear is placed at the INVITE spot', () => {
  const f = fixture()
  assert.equal(f.row.tag, 'div')
  assert.equal(f.row.children.length, 3)
  assert.ok(f.row.children.every(b => b.tag === 'button'))
  assert.ok(f.head.children.some(c => c.id === ACTIONS_STYLE_ID), 'the style is in the head')
  f.api.setState(buttonsState)
  assert.equal(f.row.style.display, 'none', 'no gear spot yet')
  f.api.place(gearAt('invite'))
  assert.equal(f.row.style.display, 'flex')
})

test('the right edge sits 8 px left of the gear, on the gear top', () => {
  assert.equal(GEAR_GAP, 8)
  assert.equal(ROW_HEIGHT, 32)
  const f = fixture()
  f.api.setState(buttonsState)
  f.api.place(gearAt('invite', 695, 104))
  assert.equal(f.row.style.left, '687px')
  assert.equal(f.row.style.top, '104px')
  f.api.place(gearAt('invite', 600, 90))
  assert.equal(f.row.style.left, '592px')
  assert.equal(f.row.style.top, '90px')
})

test('the row is hidden at every other anchor, without a lobby state and without a spot', () => {
  const f = fixture()
  f.api.setState(buttonsState)
  for (const anchor of ['normal', 'topBar', null]) {
    f.api.place(gearAt('invite'))
    assert.equal(f.row.style.display, 'flex')
    f.api.place(gearAt(anchor))
    assert.equal(f.row.style.display, 'none', String(anchor))
  }
  f.api.place(gearAt('invite'))
  f.api.setState(null)
  assert.equal(f.row.style.display, 'none', 'no state')
  f.api.setState(buttonsState)
  assert.equal(f.row.style.display, 'flex')
  f.api.place(null)
  assert.equal(f.row.style.display, 'none', 'no spot')
})

test('labels, disabled flags and titles follow the state, only writing changes', () => {
  const f = fixture()
  f.api.place(gearAt('invite'))
  f.api.setState(buttonsState)
  assert.deepEqual(f.row.children.map(b => b.textContent), ['Shuffle', 'Remind', 'Search & invite'])
  assert.deepEqual(f.row.children.map(b => b.disabled), [false, false, false])
  assert.deepEqual(f.row.children.map(b => b.title), ['', '', ''])
  const writes = f.row.writes
  f.api.setState({ ...buttonsState })
  f.api.place(gearAt('invite'))
  assert.equal(f.row.writes, writes, 'nothing rewritten')
  f.api.setState({ ...buttonsState, shuffle: { label: 'Shuffle 15s', disabled: true, title: '' } })
  assert.equal(f.row.children[0].textContent, 'Shuffle 15s')
  assert.equal(f.row.children[0].disabled, true)
})

test('a click runs the action, a disabled button does nothing', () => {
  const f = fixture()
  f.api.place(gearAt('invite'))
  f.api.setState(buttonsState)
  f.click(0)
  f.click(1)
  f.api.setState({ ...buttonsState, remind: { label: 'Remind', disabled: true, title: '' } })
  f.click(1)
  assert.deepEqual(f.actions, ['shuffle', 'remind'])
})

test('a throwing action never reaches the client', () => {
  const f = fixture()
  const bad = startActionButtons({
    doc: f.doc,
    win: {},
    onAction: () => {
      throw new Error('boom')
    },
    reattach
  })
  const row = f.body.children.filter(c => c.id === ACTIONS_ID).pop()
  bad.place(gearAt('invite'))
  bad.setState(buttonsState)
  assert.doesNotThrow(() => row.children[0].listeners.click.forEach(fn => fn({})))
})

test('the buttons use the client display font, as its flat buttons do', () => {
  const f = fixture()
  const css = f.head.children.find(c => c.id === ACTIONS_STYLE_ID).textContent
  assert.equal(BUTTON_FONT, 'var(--font-display, "LoL Display", serif)')
  assert.ok(css.includes(`font-family:${BUTTON_FONT};`))
  assert.ok(css.includes('letter-spacing:1px'))
})

test('a row and style the client swapped out are put back and rewritten', () => {
  const f = fixture()
  f.api.place(gearAt('invite'))
  f.api.setState(buttonsState)
  const copy = f.doc.createElement('div')
  copy.id = ACTIONS_ID
  f.row.remove()
  f.body.appendChild(copy)
  const style = f.head.children.find(c => c.id === ACTIONS_STYLE_ID)
  style.remove()
  f.api.place(gearAt('invite'))
  assert.equal(f.row.isConnected, true)
  assert.equal(copy.isConnected, false)
  assert.equal(style.isConnected, true)
  assert.deepEqual(f.body.children.filter(c => c.id === ACTIONS_ID), [f.row])
  assert.equal(f.row.style.left, '687px')
  assert.equal(f.row.style.display, 'flex')
})

test('a failing client never throws out of place or setState', () => {
  const f = fixture()
  f.body.appendChild = () => {
    throw new Error('boom')
  }
  f.row.remove()
  const warn = mock.method(console, 'warn', () => {})
  try {
    assert.doesNotThrow(() => {
      f.api.place(gearAt('invite'))
      f.api.setState(buttonsState)
    })
    assert.ok(warn.mock.calls.length > 0)
  } finally {
    warn.mock.restore()
  }
})

test('titleRoom: null when the lobby name fits, the room when it would reach the row', () => {
  const title = (left, scrollWidth) => ({ scrollWidth, getBoundingClientRect: () => ({ left }) })
  assert.equal(titleRoom(title(156, 239), 473), null)
  assert.equal(titleRoom(title(156, 400), 473), 473 - 16 - 156)
  assert.equal(titleRoom(null, 473), null)
  assert.equal(titleRoom(title(156, 400), NaN), null)
})

test('titleClampCss: an ellipsis rule with a 60 px floor, or nothing', () => {
  assert.equal(titleClampCss(null), '')
  const css = titleClampCss(301.7)
  assert.ok(css.startsWith(TITLE_SELECTOR + '{'))
  assert.ok(css.includes('max-width:301px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'))
  assert.ok(titleClampCss(10).includes('max-width:60px'))
})

test('glue: a long lobby name is cut to end before the row, and freed when the row hides', () => {
  const title = { scrollWidth: 400, getBoundingClientRect: () => ({ left: 156 }) }
  const f = fixture({ title, rowLeft: 473 })
  const titleStyle = f.head.children.find(c => c.id === TITLE_STYLE_ID)
  f.api.setState(buttonsState)
  f.api.place({ left: 736, top: 104, size: 32, anchor: 'invite' })
  assert.ok(titleStyle.textContent.includes('max-width:301px'))
  f.api.place(null)
  assert.equal(titleStyle.textContent, '')
})

test('glue: a lobby name that fits is left alone', () => {
  const title = { scrollWidth: 239, getBoundingClientRect: () => ({ left: 156 }) }
  const f = fixture({ title, rowLeft: 473 })
  f.api.setState(buttonsState)
  f.api.place({ left: 736, top: 104, size: 32, anchor: 'invite' })
  assert.equal(f.head.children.find(c => c.id === TITLE_STYLE_ID).textContent, '')
})
