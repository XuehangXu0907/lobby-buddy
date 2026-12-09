import test from 'node:test'
import assert from 'node:assert/strict'
import { watchDom } from './dom-watch.js'

// An element that answers closest/matches for the selectors dom-watch uses.
function el({ id = '', classes = [], parent = null } = {}) {
  const self = {
    nodeType: 1,
    id,
    classes,
    parentElement: parent,
    matches: sel => sel.split(',').some(part => test1(self, part.trim())),
    closest: sel => {
      for (let n = self; n; n = n.parentElement) if (n.matches(sel)) return n
      return null
    }
  }
  return self
}
function test1(node, sel) {
  if (sel === '[id^="room-shuffle"]') return node.id.startsWith('room-shuffle')
  if (sel === '[class^="rs-"]' || sel === '[class*=" rs-"]') return node.classes.some(c => c.startsWith('rs-'))
  return false
}

function fakeWin() {
  const frames = []
  let observer = null
  class FakeObserver {
    constructor(cb) {
      this.cb = cb
      this.connected = false
      observer = this
    }
    observe(root, options) {
      this.connected = true
      this.root = root
      this.options = options
    }
    disconnect() {
      this.connected = false
    }
  }
  return {
    win: { MutationObserver: FakeObserver, requestAnimationFrame: cb => frames.push(cb) },
    frames,
    observer: () => observer,
    flush: () => frames.splice(0).forEach(cb => cb())
  }
}

const body = el({ id: '' })
const doc = { body }

test('watchDom: a client change runs the callback once on the next frame', () => {
  const w = fakeWin()
  let runs = 0
  watchDom(w.win, doc, () => runs++)
  const o = w.observer()
  assert.equal(o.connected, true)
  assert.equal(o.root, body)
  assert.deepEqual(o.options, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })
  const client = el({ classes: ['custom-root'], parent: body })
  o.cb([{ type: 'attributes', target: client }])
  o.cb([{ type: 'childList', target: client, addedNodes: [el({ parent: client })], removedNodes: [] }])
  assert.equal(runs, 0)
  assert.equal(w.frames.length, 1)
  w.flush()
  assert.equal(runs, 1)
  o.cb([{ type: 'attributes', target: client }])
  w.flush()
  assert.equal(runs, 2)
})

test('watchDom: changes to or inside our own elements are ignored', () => {
  const w = fakeWin()
  let runs = 0
  watchDom(w.win, doc, () => runs++)
  const o = w.observer()
  const gear = el({ id: 'room-shuffle-settings-button', parent: body })
  const inside = el({ parent: gear })
  const row = el({ classes: ['custom-member-info-left'], parent: body })
  const score = el({ classes: ['rs-row-score'], parent: row })
  o.cb([
    { type: 'attributes', target: gear },
    { type: 'childList', target: inside, addedNodes: [], removedNodes: [] },
    { type: 'childList', target: body, addedNodes: [gear], removedNodes: [] },
    { type: 'childList', target: row, addedNodes: [score], removedNodes: [] }
  ])
  assert.equal(w.frames.length, 0)
  assert.equal(runs, 0)
  // A client node in the same batch still counts.
  o.cb([{ type: 'childList', target: row, addedNodes: [score, el({ parent: row })], removedNodes: [] }])
  w.flush()
  assert.equal(runs, 1)
})

test('watchDom: stop disconnects and drops a queued run; a throwing callback is contained', () => {
  const w = fakeWin()
  let runs = 0
  const stop = watchDom(w.win, doc, () => {
    runs++
    throw new Error('boom')
  })
  const o = w.observer()
  o.cb([{ type: 'attributes', target: body }])
  const warn = console.warn
  console.warn = () => {}
  try {
    w.flush()
  } finally {
    console.warn = warn
  }
  assert.equal(runs, 1)
  o.cb([{ type: 'attributes', target: body }])
  stop()
  w.flush()
  assert.equal(runs, 1)
  assert.equal(o.connected, false)
})

test('watchDom: without a MutationObserver or a body it does nothing', () => {
  let runs = 0
  const stop = watchDom({}, doc, () => runs++)
  stop()
  const w = fakeWin()
  watchDom(w.win, {}, () => runs++)
  assert.equal(w.observer(), null)
  assert.equal(runs, 0)
})
