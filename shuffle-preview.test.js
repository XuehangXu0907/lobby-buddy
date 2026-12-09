import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { startShufflePreview, buildPreviewHtml, PREVIEW_CONFIRM_ID, PREVIEW_ID, PREVIEW_STYLE_ID, PREVIEW_CLOSE_ID, PREVIEW_GAP, TEAM_COLORS } from './shuffle-preview.js'
import { reattach } from './index.js'

function node(tag) {
  const n = {
    tag,
    id: '',
    title: '',
    textContent: '',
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
  let html = ''
  Object.defineProperty(n, 'innerHTML', {
    get: () => html,
    set: v => {
      html = v
      n.writes += 1
    }
  })
  n.style = new Proxy({}, {
    set(target, key, value) {
      target[key] = value
      n.writes += 1
      return true
    }
  })
  return n
}

function fixture() {
  const head = node('head')
  const body = node('body')
  const doc = {
    head,
    body,
    listeners: {},
    createElement: tag => {
      const n = node(tag)
      n.ownerDocument = doc
      return n
    },
    querySelectorAll: selector => {
      const id = /^\[id="(.*)"\]$/.exec(selector)[1]
      return [...head.children, ...body.children].filter(c => c.id === id)
    },
    addEventListener(type, fn) {
      ;(doc.listeners[type] = doc.listeners[type] || []).push(fn)
    }
  }
  const closes = []
  const confirms = []
  const api = startShufflePreview({ doc, reattach, onClose: () => closes.push(1), onConfirm: () => confirms.push(1) })
  const root = body.children.find(c => c.id === PREVIEW_ID)
  const foot = root.children[2]
  return { api, doc, head, body, root, content: root.children[0], x: root.children[1], foot, note: foot.children[0], confirm: foot.children[1], confirms, closes }
}

const VIEW = {
  teams: [
    { label: 'Team 1', avg: '52', avgTone: 'mid', players: [{ name: 'Ann', text: '60', tone: 'high' }, { name: 'B<b>', text: '…', tone: null }] },
    { label: 'Team 2', avg: null, avgTone: null, players: [{ name: 'Cy', text: '40', tone: 'low' }] }
  ],
  note: 'Avoided teammates from the last 2 custom games'
}
const gear = (anchor, left = 695, top = 104) => ({ left, top, size: 32, anchor })

test('buildPreviewHtml puts the teams side by side with a divider, coloured headers and escaped names', () => {
  const html = buildPreviewHtml(VIEW)
  assert.ok(html.startsWith('<div class="rs-pv-body">'))
  assert.deepEqual(TEAM_COLORS, ['#0ac8b9', '#e84057'])
  const cols = html.split('<div class="rs-pv-divider"></div>')
  assert.equal(cols.length, 2)
  assert.ok(cols[0].includes('<span class="rs-pv-team" style="color:#0ac8b9">Team 1</span>'))
  assert.ok(cols[1].includes('<span class="rs-pv-team" style="color:#e84057">Team 2</span>'))
  // The average: dim label, then the number in its tone; none while a rating is missing.
  assert.ok(cols[0].includes('<span class="rs-pv-avglabel">AVG</span><span class="rs-pv-avgnum" style="color:#c8aa6e">52</span>'))
  assert.ok(!cols[1].includes('rs-pv-avg'))
  assert.ok(html.includes('color:#0ac8b9">60') && html.includes('color:#e84057">40') && html.includes('color:#a09b8c">…'))
  assert.ok(html.includes('B&lt;b&gt;') && !html.includes('<b>'))
  assert.ok(!html.includes('rs-pv-note'), 'the note is not part of the columns')
})

test('buildPreviewHtml: an empty team shows one dim dash row; the AVG label follows the language', () => {
  const html = buildPreviewHtml({ teams: [{ label: 'T', avg: null, avgTone: null, players: [] }, VIEW.teams[0]] })
  assert.ok(html.includes('<span class="rs-pv-name">—</span><span class="rs-pv-score" style="color:#a09b8c"></span>'))
})

test('the box styles: dark gradient, gold border and accent line, two columns, footer and gold Confirm', () => {
  const f = fixture()
  const css = f.head.children.find(c => c.id === PREVIEW_STYLE_ID).textContent
  for (const piece of [
    'min-width:380px;padding:0',
    'font-family:var(--font-body, "LoL Body", sans-serif);font-size:12px',
    'background:linear-gradient(180deg,#0a1428 0%,#010a13 100%);border:1px solid #785a28',
    'box-shadow:0 0 0 1px rgba(1,10,19,.9),0 8px 24px rgba(0,0,0,.7)',
    'border-radius:0',
    '::before{content:"";position:absolute;left:0;right:0;top:0;height:1px;',
    'linear-gradient(90deg,transparent,#c8aa6e,transparent)',
    'grid-template-columns:1fr 1px 1fr',
    '.rs-pv-divider{background:rgba(120,90,40,.5)}',
    '.rs-pv-col{padding:12px 14px 10px',
    'display:flex;justify-content:space-between;align-items:baseline;padding-bottom:5px;',
    'margin-bottom:6px;border-bottom:1px solid rgba(120,90,40,.45)',
    '.rs-pv-col:last-child .rs-pv-head{margin-right:16px}',
    'font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1px',
    '.rs-pv-avglabel{margin-right:4px;font-size:10px;color:#5b5a56}',
    'font-size:15px;font-weight:700',
    'gap:12px;line-height:22px',
    'color:#f0e6d2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:150px',
    'font-size:13px;font-weight:700',
    'justify-content:space-between;gap:12px;padding:8px 14px;',
    'border-top:1px solid rgba(120,90,40,.45);background:rgba(1,10,19,.6)',
    '.rs-pv-note{font-size:11px;color:#a09b8c;max-width:230px}',
    'top:2px;right:4px;width:22px;height:22px',
    'height:28px;margin:0;padding:0 18px',
    'color:#cdbe91;background:linear-gradient(180deg,#1e2328,#141a1f);border:1px solid #c8aa6e',
    'color:#f0e6d2;border-color:#f0e6d2;box-shadow:0 0 8px rgba(200,170,110,.35)',
    'color:#5b5a56;border-color:#3c3c41;cursor:default'
  ]) {
    assert.ok(css.includes(piece), piece)
  }
})

test('the note and the Confirm button live in the footer, the note follows the view', () => {
  const f = fixture()
  f.api.place(gear('invite'))
  f.api.show(VIEW)
  assert.equal(f.note.textContent, 'Avoided teammates from the last 2 custom games')
  f.api.show({ ...VIEW, note: '' })
  assert.equal(f.note.textContent, '')
  assert.equal(f.foot.children.length, 2)
})

test('the box is hidden until shown, then sits right-aligned 6 px below the row', () => {
  assert.equal(PREVIEW_GAP, 6)
  const f = fixture()
  assert.ok(f.head.children.some(c => c.id === PREVIEW_STYLE_ID))
  assert.equal(f.x.id, PREVIEW_CLOSE_ID)
  f.api.place(gear('invite'))
  assert.equal(f.root.style.display, 'none')
  f.api.show(VIEW)
  assert.equal(f.api.open, true)
  assert.equal(f.root.style.display, 'block')
  assert.equal(f.root.style.left, '687px')
  assert.equal(f.root.style.top, '142px')
  assert.ok(f.content.innerHTML.includes('Team 1'))
  f.api.place(gear('invite', 600, 90))
  assert.equal(f.root.style.left, '592px')
  assert.equal(f.root.style.top, '128px')
})

test('show replaces the content and writes only what changed', () => {
  const f = fixture()
  f.api.place(gear('invite'))
  f.api.show(VIEW)
  const writes = f.root.writes + f.content.writes
  f.api.show({ ...VIEW })
  f.api.place(gear('invite'))
  assert.equal(f.root.writes + f.content.writes, writes)
  f.api.show({ ...VIEW, note: 'Other' })
  assert.equal(f.note.textContent, 'Other')
})

test('the x and Escape close it and tell the owner; other keys do not', () => {
  const f = fixture()
  f.api.place(gear('invite'))
  f.api.show(VIEW)
  f.doc.listeners.keydown.forEach(fn => fn({ key: 'Enter' }))
  assert.equal(f.api.open, true)
  f.doc.listeners.keydown.forEach(fn => fn({ key: 'Escape' }))
  assert.equal(f.api.open, false)
  assert.equal(f.root.style.display, 'none')
  assert.equal(f.closes.length, 1)
  f.api.show(VIEW)
  f.x.listeners.click.forEach(fn => fn({}))
  assert.equal(f.api.open, false)
  assert.equal(f.closes.length, 2)
  f.doc.listeners.keydown.forEach(fn => fn({ key: 'Escape' }))
  assert.equal(f.closes.length, 2, 'nothing open, nothing to tell')
})

test('close() is silent; a row that hides closes the box and tells the owner', () => {
  const f = fixture()
  f.api.place(gear('invite'))
  f.api.show(VIEW)
  f.api.close()
  assert.equal(f.api.open, false)
  assert.equal(f.closes.length, 0)
  for (const anchor of ['normal', 'topBar', null]) {
    f.api.show(VIEW)
    f.api.place(gear(anchor))
    assert.equal(f.api.open, false, String(anchor))
    assert.equal(f.root.style.display, 'none')
    f.api.place(gear('invite'))
  }
  assert.equal(f.closes.length, 3)
  f.api.show(VIEW)
  f.api.place(null)
  assert.equal(f.api.open, false)
})

test('a box and style the client swapped out are put back and rewritten', () => {
  const f = fixture()
  f.api.place(gear('invite'))
  f.api.show(VIEW)
  const copy = f.doc.createElement('div')
  copy.id = PREVIEW_ID
  f.root.remove()
  f.body.appendChild(copy)
  f.head.children.find(c => c.id === PREVIEW_STYLE_ID).remove()
  f.api.place(gear('invite'))
  assert.equal(f.root.isConnected, true)
  assert.equal(copy.isConnected, false)
  assert.ok(f.head.children.some(c => c.id === PREVIEW_STYLE_ID))
  assert.equal(f.root.style.left, '687px')
  assert.equal(f.root.style.display, 'block')
})

test('a failing client never throws out of show, place or a close handler', () => {
  const f = fixture()
  const warn = mock.method(console, 'warn', () => {})
  try {
    f.api.place(gear('invite'))
    f.body.appendChild = () => {
      throw new Error('boom')
    }
    f.root.remove()
    assert.doesNotThrow(() => {
      f.api.show(VIEW)
      f.api.place(gear('invite'))
    })
    assert.ok(warn.mock.calls.length > 0)
    const bad = startShufflePreview({
      doc: fixture().doc,
      reattach,
      onClose: () => {
        throw new Error('boom')
      }
    })
    bad.place(gear('invite'))
    bad.show(VIEW)
    assert.doesNotThrow(() => bad.place(gear(null)))
  } finally {
    warn.mock.restore()
  }
})

test('the Confirm button sits in the box, enabled until a send is in flight, and tells the owner', () => {
  const f = fixture()
  assert.equal(f.confirm.id, PREVIEW_CONFIRM_ID)
  f.api.place(gear('invite'))
  f.api.show(VIEW)
  assert.equal(f.confirm.textContent, 'Confirm')
  assert.equal(f.confirm.disabled, false)
  f.confirm.listeners.click.forEach(fn => fn({}))
  assert.deepEqual(f.confirms, [1])
  f.api.show({ ...VIEW, confirmDisabled: true })
  assert.equal(f.confirm.disabled, true)
  f.confirm.listeners.click.forEach(fn => fn({}))
  assert.equal(f.confirms.length, 1, 'a disabled button does nothing')
  f.api.show({ ...VIEW, confirmDisabled: false })
  assert.equal(f.confirm.disabled, false)
})
