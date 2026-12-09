import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startDragGuard } from './window-drag.js'

const SELECTOR = '#room-shuffle-actions, #room-shuffle-settings, #room-shuffle-settings-pop'

// A target whose closest() says whether it belongs to our UI.
const ours = { closest: sel => (sel === SELECTOR ? ours : null) }
const client = { closest: () => null }

function fake({ withInvoke = true, throwing = false, under = client } = {}) {
  const calls = []
  const docL = {}
  const winL = {}
  const doc = {
    addEventListener: (type, fn) => ((docL[type] = docL[type] || []).push(fn)),
    elementFromPoint: () => under.value
  }
  const win = {
    addEventListener: (type, fn) => ((winL[type] = winL[type] || []).push(fn))
  }
  if (withInvoke) {
    win.riotInvoke = ({ request }) => {
      if (throwing) throw new Error('boom')
      calls.push(JSON.parse(request))
    }
  }
  const fire = (l, type, event = {}) => (l[type] || []).forEach(fn => fn(event))
  return {
    calls,
    under,
    doc,
    win,
    over: target => fire(docL, 'mouseover', { target }),
    out: relatedTarget => fire(docL, 'mouseout', { relatedTarget }),
    down: target => fire(docL, 'mousedown', { target, button: 0 }),
    up: () => fire(winL, 'mouseup', { clientX: 5, clientY: 6 }),
    blur: () => fire(winL, 'blur'),
    start: () => startDragGuard({ doc, win, selector: SELECTOR })
  }
}
const off = { name: 'Mouse.SetDragEnabled', params: [false] }
const on = { name: 'Mouse.SetDragEnabled', params: [true] }

test('drag: nothing is called at start or while moving outside our UI', () => {
  const f = fake()
  f.start()
  assert.deepEqual(f.calls, [])
  f.over(client)
  f.over(client)
  assert.deepEqual(f.calls, [])
})

test('drag: entering our UI switches drag off once, leaving switches it on', () => {
  const f = fake()
  f.start()
  f.over(ours)
  assert.deepEqual(f.calls, [off])
  f.over(ours)
  assert.deepEqual(f.calls, [off])
  f.over(client)
  assert.deepEqual(f.calls, [off, on])
})

test('drag: leaving the window or blur switches drag back on, only when it was off', () => {
  const f = fake()
  f.start()
  f.out(null)
  f.blur()
  assert.deepEqual(f.calls, [])
  f.over(ours)
  f.out(null)
  assert.deepEqual(f.calls, [off, on])
  f.over(ours)
  f.blur()
  assert.deepEqual(f.calls, [off, on, off, on])
  f.out(null)
  assert.equal(f.calls.length, 4)
})

test('drag: a mouseout into another element is ignored', () => {
  const f = fake()
  f.start()
  f.over(ours)
  f.out(client)
  assert.deepEqual(f.calls, [off])
})

test('drag: a held press keeps drag off until mouseup over the client', () => {
  const f = fake()
  f.start()
  f.over(ours)
  f.down(ours)
  f.over(client)
  assert.deepEqual(f.calls, [off])
  f.under.value = client
  f.up()
  assert.deepEqual(f.calls, [off, on])
})

test('drag: mouseup over our UI keeps drag off', () => {
  const f = fake()
  f.start()
  f.over(ours)
  f.down(ours)
  f.over(client)
  f.under.value = ours
  f.up()
  assert.deepEqual(f.calls, [off])
})

test('drag: mouseup without elementFromPoint switches drag on', () => {
  const f = fake()
  f.doc.elementFromPoint = undefined
  f.start()
  f.over(ours)
  f.down(ours)
  f.up()
  assert.deepEqual(f.calls, [off, on])
})

test('drag: after the press ends, moving outside works again', () => {
  const f = fake()
  f.start()
  f.over(ours)
  f.down(ours)
  f.under.value = ours
  f.up()
  f.over(client)
  assert.deepEqual(f.calls, [off, on])
})

test('drag: no riotInvoke means no throw and no call', () => {
  const f = fake({ withInvoke: false })
  f.start()
  assert.doesNotThrow(() => {
    f.over(ours)
    f.out(null)
    f.blur()
  })
})

test('drag: a throwing riotInvoke never escapes the handler', () => {
  const f = fake({ throwing: true })
  f.start()
  assert.doesNotThrow(() => {
    f.over(ours)
    f.over(client)
  })
})
