import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { startLegacyGuard, LEGACY_STYLE_ID, LEGACY_CSS } from './legacy-guard.js'
import { t, setLanguage } from './i18n.js'

function fakeDoc({ oldCopy = false } = {}) {
  const doc = {
    oldCopy,
    appended: [],
    head: { appendChild: el => doc.appended.push(el) },
    createElement: tag => ({ tag }),
    getElementById: id => doc.appended.find(el => el.id === id) || null,
    querySelector: sel => (sel === '[id^="room-shuffle-"]' && doc.oldCopy ? { id: 'room-shuffle-settings' } : null)
  }
  return doc
}

function fakeWin() {
  const win = {
    ticks: [],
    cleared: [],
    setInterval: fn => {
      win.ticks.push(fn)
      return win.ticks.length
    },
    clearInterval: id => win.cleared.push(id)
  }
  return win
}

test('the old-copy style rule is always injected, once', () => {
  const doc = fakeDoc()
  startLegacyGuard({ doc, win: fakeWin(), onOldCopy: () => {} })
  startLegacyGuard({ doc, win: fakeWin(), onOldCopy: () => {} })
  assert.equal(doc.appended.length, 1)
  assert.equal(doc.appended[0].id, LEGACY_STYLE_ID)
  assert.equal(LEGACY_STYLE_ID, 'lobby-buddy-legacy-style')
  assert.equal(doc.appended[0].textContent, LEGACY_CSS)
  assert.equal(LEGACY_CSS, '[id^="room-shuffle-"]{display:none!important}')
})

test('an old copy present at start warns once and the watch stops', () => {
  const doc = fakeDoc({ oldCopy: true })
  const win = fakeWin()
  const seen = []
  const guard = startLegacyGuard({ doc, win, onOldCopy: () => seen.push('warn') })
  guard.check()
  win.ticks[0]()
  assert.deepEqual(seen, ['warn'])
  assert.deepEqual(win.cleared, [1])
})

test('an old copy that appears later is caught by the poll, once', () => {
  const doc = fakeDoc()
  const win = fakeWin()
  const seen = []
  startLegacyGuard({ doc, win, onOldCopy: () => seen.push('warn') })
  win.ticks[0]()
  assert.deepEqual(seen, [])
  doc.oldCopy = true
  win.ticks[0]()
  win.ticks[0]()
  assert.deepEqual(seen, ['warn'])
})

test('after 60 s the poll stops without a warning', () => {
  const doc = fakeDoc()
  const win = fakeWin()
  let time = 1000
  const seen = []
  startLegacyGuard({ doc, win, onOldCopy: () => seen.push('warn'), now: () => time })
  time += 59000
  win.ticks[0]()
  assert.deepEqual(win.cleared, [])
  time += 1000
  win.ticks[0]()
  assert.deepEqual(win.cleared, [1])
  doc.oldCopy = true
  win.ticks[0]()
  assert.deepEqual(seen, [])
})

test('the guard never throws, whatever the page or the callback does', () => {
  const warn = mock.method(console, 'warn', () => {})
  try {
    const broken = { head: null, createElement: () => ({}), querySelector: () => { throw new Error('dom') } }
    assert.doesNotThrow(() => startLegacyGuard({ doc: broken, win: fakeWin(), onOldCopy: () => {} }))
    assert.doesNotThrow(() => startLegacyGuard({ doc: fakeDoc({ oldCopy: true }), win: fakeWin(), onOldCopy: () => { throw new Error('toast') } }))
    assert.doesNotThrow(() => startLegacyGuard({ doc: fakeDoc(), win: {}, onOldCopy: () => {} }))
  } finally {
    warn.mock.restore()
  }
})

test('toastOldCopy reads in all three languages', () => {
  const seen = {}
  for (const l of ['en', 'zh-Hans', 'zh-Hant']) {
    setLanguage(l)
    seen[l] = t('toastOldCopy')
  }
  setLanguage('en')
  assert.equal(seen.en, 'An old room-shuffle copy is still installed. Delete the room-shuffle folder in Pengu Loader\\plugins, or run install-update.cmd.')
  assert.equal(seen['zh-Hans'], '旧版 room-shuffle 还装着，请删除 Pengu Loader\\plugins 里的 room-shuffle 文件夹，或运行 install-update.cmd。')
  assert.equal(seen['zh-Hant'], '舊版 room-shuffle 還裝著，請刪除 Pengu Loader\\plugins 裡的 room-shuffle 資料夾，或執行 install-update.cmd。')
})
