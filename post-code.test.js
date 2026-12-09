import test from 'node:test'
import assert from 'node:assert/strict'
import { sha256Hex, signLine, verifyLine, newNonce } from './post-code.js'

const base = { text: '【一队 均分53】Ann、Bob#NA1', puuid: 'p1', partyId: 'party-1', nonce: 'ABC', team: 1 }
const verify = (body, extra = {}) => verifyLine({ body, fromPuuid: 'p1', partyId: 'party-1', ...extra })

test('sha256 matches the known test vectors', () => {
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  assert.equal(
    sha256Hex('a'.repeat(100)),
    '2816597888e4a0d3a36b82b83316ab32680eb8f00f8cd3b904d681246d285a0e'
  )
})

test('newNonce gives 3 characters of the base32 alphabet', () => {
  assert.match(newNonce(), /^[0-9A-HJKMNP-TV-Z]{3}$/)
  assert.equal(newNonce(() => 0), '000')
  assert.equal(newNonce(() => 0.999999), 'ZZZ')
})

test('signLine and verifyLine round trip', () => {
  const line = signLine(base)
  assert.match(line, /^【一队 均分53】Ann、Bob#NA1 〔ABC[0-9A-HJKMNP-TV-Z]{5}〕$/)
  assert.deepEqual(verify(line), { ok: true, text: base.text, nonce: 'ABC', team: 1 })
  assert.equal(verify(signLine({ ...base, team: 2 })).team, 2)
  assert.equal(verify(`  ${line}  `).ok, true, 'surrounding whitespace is trimmed')
})

test('verifyLine rejects edited, copied, replayed, missing and altered codes', () => {
  const line = signLine(base)
  const reason = (body, extra) => verify(body, extra).reason
  assert.equal(reason(line.replace('Ann', 'Amn')), 'bad-code')
  assert.equal(reason(line, { fromPuuid: 'p2' }), 'bad-code')
  assert.equal(reason(line, { partyId: 'party-2' }), 'bad-code')
  assert.equal(reason(base.text), 'no-code')
  assert.equal(reason(line.slice(0, -2) + 'A〕'), 'bad-code', 'wrong code')
  assert.equal(verify(line.slice(0, -2) + line.slice(-2).toLowerCase()).ok, false, 'lowercase code')
  assert.equal(verify(line.toLowerCase()).ok, false)
  assert.equal(reason(line.replace('〔', '[').replace('〕', ']')), 'no-code')
  assert.equal(reason(line.replace(' 〔', '〔')), 'no-code', 'the space is part of the format')
  assert.equal(reason(line, { fromPuuid: '' }), 'missing-input')
  assert.equal(reason(line, { partyId: undefined }), 'missing-input')
  assert.equal(reason(null), 'no-code')
})

test('signLine refuses missing inputs', () => {
  assert.equal(signLine({ ...base, puuid: '' }), null)
  assert.equal(signLine({ ...base, partyId: undefined }), null)
  assert.equal(signLine({ ...base, team: 3 }), null)
  assert.equal(signLine({ ...base, nonce: 'ab' }), null)
  assert.equal(signLine({ ...base, text: ' ' }), null)
})
