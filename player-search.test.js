import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseRiotId,
  lookupPlayer,
  invitePlayer,
  buildSearchHtml,
  buildSearchView,
  startPlayerSearch,
  SEARCH_ID,
  SEARCH_INLINE_ID,
  SEARCH_STYLE_ID,
  SEARCH_CLOSE_ID,
  SEARCH_INVITE_ID,
  SEARCH_DEBOUNCE_MS
} from './player-search.js'
import { startShufflePreview, PREVIEW_ID } from './shuffle-preview.js'
import { reattach, lobbyPuuids } from './index.js'
import { setLanguage } from './i18n.js'

setLanguage('en')

// --- parseRiotId

test('parseRiotId turns no-break, fixed-width and ideographic spaces into one plain space', () => {
  assert.deepEqual(parseRiotId('Foo Bar#NA1'), { gameName: 'Foo Bar', tagLine: 'NA1' })
  assert.deepEqual(parseRiotId('Foo　　Bar#NA1'), { gameName: 'Foo Bar', tagLine: 'NA1' })
  assert.deepEqual(parseRiotId(' Foo   Bar  # NA1　'), { gameName: 'Foo Bar', tagLine: 'NA1' })
  for (let code = 0x2000; code <= 0x200a; code++) {
    assert.deepEqual(parseRiotId(`A${String.fromCharCode(code)}B#X`), { gameName: 'A B', tagLine: 'X' })
  }
  assert.deepEqual(parseRiotId('Foo   Bar#NA1'), { gameName: 'Foo Bar', tagLine: 'NA1' })
  assert.equal(parseRiotId(' #NA1'), null)
})

test('parseRiotId reads Name#TAG, with spaces and the fullwidth hash', () => {
  assert.deepEqual(parseRiotId('Faker#KR1'), { gameName: 'Faker', tagLine: 'KR1' })
  assert.deepEqual(parseRiotId('  My Name  #  EUW  '), { gameName: 'My Name', tagLine: 'EUW' })
  assert.deepEqual(parseRiotId('名字＃0001'), { gameName: '名字', tagLine: '0001' })
})

test('parseRiotId drops invisible marks, also inside the text', () => {
  assert.deepEqual(parseRiotId('⁦Faker⁩​#‎KR1﻿'), { gameName: 'Faker', tagLine: 'KR1' })
  assert.deepEqual(parseRiotId('Fa​ker#K‪R1'), { gameName: 'Faker', tagLine: 'KR1' })
  assert.deepEqual(parseRiotId('⁠Faker⁠#KR1'), { gameName: 'Faker', tagLine: 'KR1' })
})

test('parseRiotId splits on the last hash and refuses missing parts', () => {
  assert.deepEqual(parseRiotId('a#b#TAG'), { gameName: 'a#b', tagLine: 'TAG' })
  for (const bad of ['', '   ', 'Faker', '#KR1', 'Faker#', ' # ', '​#​', null, undefined]) {
    assert.equal(parseRiotId(bad), null, String(bad))
  }
})

// --- lookupPlayer / invitePlayer

const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body })

test('lookupPlayer finds a player through the alias and the puuid', async () => {
  const calls = []
  const fetchFn = async url => {
    calls.push(url)
    if (url.startsWith('/lol-summoner/v1/alias/lookup')) return res(200, { alias: { gameName: 'Faker', tagLine: 'KR1' }, puuid: 'p1' })
    return res(200, { summonerId: 77, summonerLevel: 512, gameName: 'Faker', tagLine: 'KR1' })
  }
  const player = await lookupPlayer(fetchFn, { gameName: 'Faker', tagLine: 'KR1' })
  assert.deepEqual(player, { puuid: 'p1', summonerId: 77, gameName: 'Faker', tagLine: 'KR1', level: 512 })
  assert.deepEqual(calls, ['/lol-summoner/v1/alias/lookup?gameName=Faker&tagLine=KR1', '/lol-summoner/v2/summoners/puuid/p1'])
})

test('lookupPlayer encodes Chinese names and spaces', async () => {
  const calls = []
  const fetchFn = async url => {
    calls.push(url)
    return res(404, {})
  }
  assert.equal(await lookupPlayer(fetchFn, { gameName: '我的 名字', tagLine: 'A&B' }), null)
  assert.equal(
    calls[0],
    `/lol-summoner/v1/alias/lookup?gameName=${encodeURIComponent('我的 名字')}&tagLine=A%26B`
  )
  assert.ok(calls[0].includes('%20') && !calls[0].includes(' '))
})

test('lookupPlayer: a 404 is null, any other error throws', async () => {
  assert.equal(await lookupPlayer(async () => res(404, {}), { gameName: 'a', tagLine: 'b' }), null)
  await assert.rejects(lookupPlayer(async () => res(500, {}), { gameName: 'a', tagLine: 'b' }))
  const second = async url => (url.includes('alias') ? res(200, { puuid: 'p' }) : res(503, {}))
  await assert.rejects(lookupPlayer(second, { gameName: 'a', tagLine: 'b' }))
  await assert.rejects(lookupPlayer(async () => { throw new Error('net') }, { gameName: 'a', tagLine: 'b' }))
})

test('invitePlayer posts the summoner id and throws on a failure', async () => {
  const calls = []
  await invitePlayer(async (url, init) => (calls.push([url, init]), res(204, {})), 77)
  assert.equal(calls[0][0], '/lol-lobby/v2/lobby/invitations')
  assert.equal(calls[0][1].method, 'POST')
  assert.equal(calls[0][1].headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(calls[0][1].body), [{ toSummonerId: 77 }])
  await assert.rejects(invitePlayer(async () => res(500, {}), 77))
})

// --- views

const PLAYER = { puuid: 'p1', summonerId: 77, gameName: 'Fa<k>er', tagLine: 'KR1', level: 30 }
const READY = {
  state: 'ready',
  rating: { rating: 72.4, count: 18, mark: null, kda: { kills: 90, deaths: 36, assists: 90, games: 18 }, champions: { 1: 10, 2: 8 }, items: {} }
}
const typeOf = id => (id === '1' ? 'melee' : 'ranged')

test('the status area for every phase', () => {
  assert.ok(buildSearchHtml({ phase: 'idle' }).includes('Paste a full Riot ID, e.g. Name#TAG'))
  assert.ok(buildSearchHtml({ phase: 'needTag' }).includes('Needs the full Name#TAG'))
  assert.ok(buildSearchHtml({ phase: 'searching' }).includes('Searching…'))
  assert.ok(buildSearchHtml({ phase: 'notFound' }).includes('rs-ps-error">No player with this Riot ID'))
  assert.ok(buildSearchHtml({ phase: 'failed' }).includes('rs-ps-error">Search failed, try again'))
})

test('a found player: name, tag, level, rating, KDA, style and games', () => {
  const html = buildSearchHtml({ phase: 'found', player: PLAYER }, { info: READY, typeOf })
  assert.ok(html.includes('Fa&lt;k&gt;er') && !html.includes('<k>'))
  assert.ok(html.includes('#KR1') && html.includes('Lv 30'))
  assert.ok(html.includes('>RATING<') && html.includes('color:#0ac8b9">72<'))
  assert.ok(html.includes('KDA <span class="rs-ps-val">'))
  assert.ok(html.includes('>Mixed<') || html.includes('>Frontline<') || html.includes('>Ranged<'))
  assert.ok(html.includes('18 games'))
})

test('a found player with a rating that is loading, missing or failed', () => {
  const found = { phase: 'found', player: PLAYER }
  assert.ok(buildSearchHtml(found, { info: { state: 'loading' } }).includes('rs-ps-dim">…'))
  assert.ok(buildSearchHtml(found, {}).includes('rs-ps-dim">…'))
  assert.ok(buildSearchHtml(found, { info: { state: 'failed' } }).includes('Unavailable'))
  const none = { state: 'ready', rating: { rating: 50, count: 0, mark: 'none' } }
  assert.ok(buildSearchHtml(found, { info: none }).includes('No games'))
})

test('the Invite button: disabled until found, in lobby, invited, running', () => {
  const found = { phase: 'found', player: PLAYER }
  assert.deepEqual(buildSearchView({ phase: 'idle' }).invite, { label: 'Invite', disabled: true, show: false })
  assert.deepEqual(buildSearchView({ phase: 'searching' }).invite, { label: 'Invite', disabled: true, show: false })
  assert.deepEqual(buildSearchView(found, {}).invite, { label: 'Invite', disabled: false, show: true })
  assert.deepEqual(buildSearchView(found, { inLobby: true }).invite, { label: 'In lobby', disabled: true, show: true })
  assert.equal(buildSearchView(found, { inLobby: true, invited: true }).invite.label, 'In lobby', 'in lobby outranks invited')
  assert.equal(buildSearchView(found, { invited: true }).invite.label, 'Invited')
  assert.deepEqual(buildSearchView(found, { invited: true }).invite, { label: 'Invited', disabled: true, show: true })
  assert.deepEqual(buildSearchView(found, { inviting: true }).invite, { label: 'Invite', disabled: true, show: true })
})

test('lobbyPuuids reads members of a normal lobby and the custom team lists, not bots', () => {
  const normal = { partyId: 'n', gameConfig: { isCustom: false }, members: [{ puuid: 'a' }, { puuid: 'b', isBot: true }] }
  assert.deepEqual([...lobbyPuuids(normal)], ['a'])
  const custom = {
    gameConfig: { isCustom: true, customTeam100: [{ puuid: 'c' }], customTeam200: [{ puuid: 'd' }], customSpectators: [{ puuid: 'e' }] }
  }
  assert.deepEqual([...lobbyPuuids(custom)].sort(), ['c', 'd', 'e'])
  assert.equal(lobbyPuuids(null).size, 0)
})

// --- the popup glue

function node(tag) {
  const n = {
    tag,
    id: '',
    title: '',
    value: '',
    textContent: '',
    isConnected: false,
    parent: null,
    children: [],
    listeners: {},
    focused: 0,
    ownerDocument: null,
    innerHTML: '',
    style: {},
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
    },
    focus() {
      n.focused += 1
    }
  }
  return n
}

function fixture(extra = {}) {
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
  const events = { search: [], invite: 0, close: 0, open: 0 }
  const api = startPlayerSearch({
    doc,
    reattach,
    onSearch: text => events.search.push(text),
    onInvite: () => events.invite++,
    onClose: () => events.close++,
    inlineAllowed: extra.inlineAllowed,
    onOpen: () => {
      events.open++
      if (extra.openView) api.show(extra.openView)
    }
  })
  const root = body.children.find(c => c.id === SEARCH_ID)
  const inline = body.children.find(c => c.id === SEARCH_INLINE_ID)
  const fire = (target, type, event = {}) => (target.listeners[type] || []).forEach(fn => fn(event))
  return {
    api, doc, head, body, root, inline, events, fire,
    input: root.children[0].children[0],
    result: root.children[0].children[1].children[0],
    x: root.children[1],
    invite: root.children[0].children[1].children[1],
    inlineInput: inline.children[0]
  }
}

const VIEW = { html: '<b>x</b>', invite: { label: 'Invite', disabled: false } }
const gear = (anchor, left = 695, top = 104) => ({ left, top, size: 32, anchor })

test('the popup has the preview frame, 340 px wide, with its input and a gold Invite', () => {
  const f = fixture()
  const css = f.head.children.find(c => c.id === SEARCH_STYLE_ID).textContent
  for (const piece of [
    'width:340px',
    'background:linear-gradient(180deg,#0a1428 0%,#010a13 100%);border:1px solid #785a28',
    'box-shadow:0 0 0 1px rgba(1,10,19,.9),0 8px 24px rgba(0,0,0,.7)',
    'linear-gradient(90deg,transparent,#c8aa6e,transparent)',
    '.rs-ps-top{padding:10px 12px}',
    'width:calc(100% - 26px);height:28px;margin:0;padding:0 8px;box-sizing:border-box',
    'color:#f0e6d2;background:#010a13;border:1px solid #785a28',
    ':focus{border-color:#c8aa6e}',
    '::placeholder{color:#5b5a56}',
    '.rs-ps-row{display:flex;align-items:center;gap:12px}',
    '.rs-ps-result{flex:1;min-width:0;min-height:32px',
    '.rs-ps-line1{display:flex;align-items:baseline;gap:8px',
    'height:26px;margin:0;padding:0 14px',
    'color:#cdbe91;background:linear-gradient(180deg,#1e2328,#141a1f);border:1px solid #c8aa6e'
  ]) {
    assert.ok(css.includes(piece), piece)
  }
  assert.equal(f.x.id, SEARCH_CLOSE_ID)
  assert.equal(f.invite.id, SEARCH_INVITE_ID)
  assert.ok(!css.includes('rs-ps-foot'))
})

test('opening focuses the input and sits where the preview goes', () => {
  const f = fixture()
  f.api.place(gear('invite'))
  assert.equal(f.root.style.display, 'none')
  f.api.show(VIEW)
  assert.equal(f.api.open, true)
  assert.equal(f.root.style.display, 'block')
  assert.equal(f.input.focused, 1)
  assert.equal(f.root.style.left, '687px')
  assert.equal(f.root.style.top, '142px')
  assert.equal(f.result.innerHTML, '<b>x</b>')
  assert.equal(f.input.placeholder, 'Search & invite · Paste Name#TAG')
  f.api.show({ ...VIEW, html: 'y' })
  assert.equal(f.input.focused, 1, 'a new view does not steal the focus again')
  assert.equal(f.inline.style.display, 'none', 'no inline box at the INVITE spot')
})

test('paste fires onSearch on the next tick, Enter at once, typing after 500 ms', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const f = fixture()
    f.api.place(gear('invite'))
    f.api.show(VIEW)
    f.input.value = 'A#B'
    f.fire(f.input, 'paste')
    f.fire(f.input, 'input')
    assert.deepEqual(f.events.search, [])
    mock.timers.tick(0)
    assert.deepEqual(f.events.search, ['A#B'])
    mock.timers.tick(1000)
    assert.equal(f.events.search.length, 2 - 1, 'the paste cancelled the typing timer')
    f.input.value = 'C#D'
    f.fire(f.input, 'keydown', { key: 'Enter' })
    assert.deepEqual(f.events.search, ['A#B', 'C#D'])
    f.input.value = 'E#F'
    f.fire(f.input, 'input')
    mock.timers.tick(SEARCH_DEBOUNCE_MS - 1)
    assert.equal(f.events.search.length, 2)
    f.fire(f.input, 'input')
    mock.timers.tick(SEARCH_DEBOUNCE_MS - 1)
    assert.equal(f.events.search.length, 2, 'typing restarts the wait')
    mock.timers.tick(1)
    assert.deepEqual(f.events.search, ['A#B', 'C#D', 'E#F'])
  } finally {
    mock.timers.reset()
  }
})

test('IME: no search while composing, one after compositionend, and the confirming Enter does not search', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const f = fixture()
    f.api.place(gear('invite'))
    f.api.show(VIEW)
    f.fire(f.input, 'compositionstart')
    f.input.value = 'ni'
    f.fire(f.input, 'input', { isComposing: true })
    mock.timers.tick(SEARCH_DEBOUNCE_MS * 2)
    assert.deepEqual(f.events.search, [], 'half-composed text is not searched')
    f.fire(f.input, 'keydown', { key: 'Enter', isComposing: true, keyCode: 229 })
    f.fire(f.input, 'keydown', { key: 'Enter', keyCode: 229 })
    assert.deepEqual(f.events.search, [], 'the Enter that confirms the composition')
    f.input.value = '你好#CN1'
    f.fire(f.input, 'input', { isComposing: true })
    f.fire(f.input, 'compositionend')
    mock.timers.tick(SEARCH_DEBOUNCE_MS - 1)
    assert.deepEqual(f.events.search, [])
    mock.timers.tick(1)
    assert.deepEqual(f.events.search, ['你好#CN1'])
    f.fire(f.input, 'keydown', { key: 'Enter', keyCode: 13 })
    assert.equal(f.events.search.length, 2, 'a plain Enter searches at once')
  } finally {
    mock.timers.reset()
  }
})

test('onSearch throwing never reaches the client', () => {
  const warn = mock.method(console, 'warn', () => {})
  try {
    const f = fixture()
    const api = startPlayerSearch({ doc: f.doc, reattach, onSearch: () => { throw new Error('x') } })
    api.place(gear('invite'))
    api.show(VIEW)
    const input = f.body.children.filter(c => c.id === SEARCH_ID).pop().children[0].children[0]
    ;(input.listeners.keydown || []).forEach(fn => fn({ key: 'Enter' }))
  } finally {
    warn.mock.restore()
  }
})

test('Escape and the x close it and tell onClose; close() is silent', () => {
  const f = fixture()
  f.api.place(gear('invite'))
  f.api.show(VIEW)
  f.fire(f.doc, 'keydown', { key: 'a' })
  assert.equal(f.api.open, true)
  f.fire(f.doc, 'keydown', { key: 'Escape' })
  assert.equal(f.api.open, false)
  assert.equal(f.root.style.display, 'none')
  assert.equal(f.events.close, 1)
  f.api.show(VIEW)
  f.fire(f.x, 'click')
  assert.equal(f.events.close, 2)
  f.api.show(VIEW)
  f.api.close()
  assert.equal(f.events.close, 2)
})

test('place(null) or another anchor closes it; toggle opens through onOpen and closes', () => {
  const f = fixture({ openView: VIEW })
  f.api.place(gear('invite'))
  f.api.toggle()
  assert.equal(f.events.open, 1)
  assert.equal(f.api.open, true)
  f.api.toggle()
  assert.equal(f.api.open, false)
  assert.equal(f.events.close, 0)
  f.api.toggle()
  f.api.place(null)
  assert.equal(f.api.open, false)
  assert.equal(f.events.close, 1)
  f.api.place(gear('invite'))
  f.api.toggle()
  f.api.place(gear('topBar'))
  assert.equal(f.api.open, false)
  assert.equal(f.events.close, 2)
})

test('the Invite button reports clicks only while enabled', () => {
  const f = fixture()
  f.api.place(gear('invite'))
  f.api.show(VIEW)
  f.fire(f.invite, 'click')
  assert.equal(f.events.invite, 1)
  f.api.show({ html: '', invite: { label: 'Invited', disabled: true } })
  assert.equal(f.invite.textContent, 'Invited')
  f.fire(f.invite, 'click')
  assert.equal(f.events.invite, 1)
})

test('only one popup is open at a time with the shuffle preview', () => {
  const f = fixture()
  const preview = startShufflePreview({ doc: f.doc, reattach })
  const previewRoot = f.body.children.find(c => c.id === PREVIEW_ID)
  const spot = gear('invite')
  preview.place(spot)
  f.api.place(spot)
  // The same spot: the search takes the place of the preview, as index.js arranges.
  preview.show({ teams: [{ label: 'T1', avg: null, avgTone: null, players: [] }, { label: 'T2', avg: null, avgTone: null, players: [] }] })
  f.api.show(VIEW)
  preview.close()
  assert.equal(previewRoot.style.display, 'none')
  assert.equal(f.root.style.display, 'block')
  assert.equal(previewRoot.style.top, f.root.style.top, 'both hang at the same place')
  assert.equal(previewRoot.style.left, f.root.style.left)
})

// --- the inline box in the normal lobby

test('the inline box shows only for the normal anchor, left of the gear and centred on it', () => {
  const f = fixture()
  assert.equal(f.inline.style.display, undefined)
  f.api.place(gear('normal', 900, 20))
  assert.equal(f.inline.style.display, 'block')
  assert.equal(f.inline.style.left, '610px')
  assert.equal(f.inline.style.top, '22px', 'centred on the 32 px gear')
  f.api.place({ left: 900, top: 20, size: 24, anchor: 'normal' })
  assert.equal(f.inline.style.top, '18px', 'centred on a 24 px gear')
  for (const anchor of ['invite', 'topBar', null]) {
    f.api.place(gear('normal', 900, 20))
    f.api.place(gear(anchor))
    assert.equal(f.inline.style.display, 'none', String(anchor))
  }
  f.api.place(gear('normal'))
  f.api.place(null)
  assert.equal(f.inline.style.display, 'none')
  assert.equal(f.inlineInput.placeholder, 'Search & invite · Paste Name#TAG')
})

test('the inline box styles: 280 x 28, client input look, magnifier icon', () => {
  const f = fixture()
  const css = f.head.children.find(c => c.id === SEARCH_STYLE_ID).textContent
  for (const piece of [
    'width:280px;height:28px',
    'padding:0 8px 0 28px',
    'background:#010a13;border:1px solid #3c3c41;border-radius:0',
    'outline:none;box-shadow:none',
    ':hover{border-color:#785a28}',
    ':focus{border-color:#c8aa6e;outline:none;box-shadow:none}',
    'left:9px',
    'pointer-events:none',
    ':focus + .rs-ps-icon{color:#c8aa6e}'
  ]) {
    assert.ok(css.includes(piece), piece)
  }
  assert.ok(f.inline.children[1].innerHTML.includes('<svg width="14" height="14"'))
})

test('typing in the inline box opens the popup under it, without its own input', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const f = fixture({ openView: VIEW })
    f.api.place(gear('normal', 900, 20))
    f.inlineInput.value = 'A#B'
    f.fire(f.inlineInput, 'paste')
    mock.timers.tick(0)
    assert.equal(f.events.open, 1)
    assert.deepEqual(f.events.search, ['A#B'])
    assert.equal(f.root.style.display, 'block')
    // Right edge on the box's right edge (gear left - 10), 6 px below its bottom (22 + 28 + 6).
    assert.equal(f.root.style.left, '890px')
    assert.equal(f.root.style.top, '56px')
    assert.equal(f.input.style.display, 'none')
    assert.equal(f.input.focused, 0)
    assert.equal(f.result.parentNode ? f.result.parentNode.style.marginTop : f.root.children[0].children[1].style.marginTop, '0px')
    assert.equal(f.x.style.display, 'none')
  } finally {
    mock.timers.reset()
  }
})

test('the inline box shows only while inlineAllowed says so, and refresh() closes a popup that lost its box', () => {
  let allowed = false
  const f = fixture({ inlineAllowed: () => allowed })
  f.api.place(gear('normal', 900, 20))
  assert.equal(f.inline.style.display, 'none', 'a lobby that is not ARAM Mayhem')
  allowed = true
  f.api.refresh()
  assert.equal(f.inline.style.display, 'block')
  f.api.show(VIEW)
  assert.equal(f.root.style.display, 'block')
  allowed = false
  f.api.refresh()
  assert.equal(f.inline.style.display, 'none')
  assert.equal(f.api.open, false)
  assert.equal(f.events.close, 1)
  // The Find row's own popup is not affected.
  f.api.place(gear('invite'))
  f.api.show(VIEW)
  f.api.refresh()
  assert.equal(f.api.open, true)
})

test('outside click, Escape and the x close the inline popup; focusing the box with text reopens it', () => {
  const f = fixture({ openView: VIEW })
  f.api.place(gear('normal', 900, 20))
  f.inlineInput.value = 'A#B'
  f.fire(f.inlineInput, 'focus')
  assert.equal(f.api.open, true)
  f.fire(f.doc, 'mousedown', { target: f.input })
  assert.equal(f.api.open, true, 'inside the popup')
  f.fire(f.doc, 'mousedown', { target: f.inlineInput })
  assert.equal(f.api.open, true, 'inside the inline box')
  f.fire(f.doc, 'mousedown', { target: node('div') })
  assert.equal(f.api.open, false)
  f.fire(f.inlineInput, 'focus')
  assert.equal(f.api.open, true, 'focus with text reopens')
  f.fire(f.doc, 'keydown', { key: 'Escape' })
  assert.equal(f.api.open, false)
  f.fire(f.inlineInput, 'focus')
  f.fire(f.x, 'click')
  assert.equal(f.api.open, false)
  f.inlineInput.value = '  '
  f.fire(f.inlineInput, 'focus')
  assert.equal(f.api.open, false, 'no text, nothing to reopen')
})

test('an outside click does not close the Find popup, and a spot change closes the inline one', () => {
  const f = fixture()
  f.api.place(gear('invite'))
  f.api.show(VIEW)
  f.fire(f.doc, 'mousedown', { target: node('div') })
  assert.equal(f.api.open, true)
  f.api.close()
  f.api.place(gear('normal'))
  f.api.show(VIEW)
  f.api.place(gear('invite'))
  assert.equal(f.api.open, false)
})

test('reset empties both boxes and closes', () => {
  const f = fixture()
  f.api.place(gear('invite'))
  f.api.show(VIEW)
  f.input.value = 'x'
  f.inlineInput.value = 'y'
  f.api.reset()
  assert.equal(f.api.open, false)
  assert.equal(f.input.value, '')
  assert.equal(f.inlineInput.value, '')
})
