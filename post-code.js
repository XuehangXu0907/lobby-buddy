// A code on every team line the plugin posts, so a hand-typed, edited, copied or
// replayed team line can be told from a real one. The code binds the line's text
// to the sender (puuid), the lobby (partyId), one send (nonce) and the team.
// Pure and synchronous: a compact SHA-256, no crypto.subtle, no dependencies.

// Stays 'room-shuffle/v1': part of the signed-post protocol shared with older versions.
const SALT = 'room-shuffle/v1'
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const NONCE_LENGTH = 3
const MAC_LENGTH = 5
const CODE_AT_END = /^(.*) 〔([0-9A-HJKMNP-TV-Z]{8})〕$/s

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
])

const rotr = (x, n) => (x >>> n) | (x << (32 - n))

// SHA-256 of a string (UTF-8) as 8 big-endian 32-bit words.
export function sha256Words(text) {
  const data = new TextEncoder().encode(text)
  const padded = new Uint8Array(Math.ceil((data.length + 9) / 64) * 64)
  padded.set(data)
  padded[data.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(padded.length - 8, Math.floor((data.length * 8) / 2 ** 32))
  view.setUint32(padded.length - 4, (data.length * 8) >>> 0)
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ])
  const w = new Uint32Array(64)
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4)
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let [a, b, c, d, e, f, g, hh] = h
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0
      hh = g
      g = f
      f = e
      e = (d + t1) >>> 0
      d = c
      c = b
      b = a
      a = (t1 + t2) >>> 0
    }
    const next = [a, b, c, d, e, f, g, hh]
    for (let i = 0; i < 8; i++) h[i] = (h[i] + next[i]) >>> 0
  }
  return Array.from(h)
}

export function sha256Hex(text) {
  return sha256Words(text).map(x => x.toString(16).padStart(8, '0')).join('')
}

// The first 25 bits of the hash as 5 base32 characters.
function mac({ text, puuid, partyId, nonce, team }) {
  const first = sha256Words([SALT, puuid, partyId, nonce, String(team), text].join('\n'))[0]
  let out = ''
  for (let i = 0; i < MAC_LENGTH; i++) out += ALPHABET[(first >>> (27 - i * 5)) & 31]
  return out
}

// random: () => number in [0, 1). Returns 3 base32 characters.
export function newNonce(random = Math.random) {
  let out = ''
  for (let i = 0; i < NONCE_LENGTH; i++) out += ALPHABET[Math.min(31, Math.floor(random() * 32))]
  return out
}

const present = value => typeof value === 'string' && value.length > 0

// The line with its code: text, one space, 〔nonce + mac〕. null without the inputs.
export function signLine({ text, puuid, partyId, nonce, team }) {
  const clean = String(text == null ? '' : text).trim()
  if (!clean || !present(puuid) || !present(partyId) || (team !== 1 && team !== 2)) return null
  if (!new RegExp(`^[${ALPHABET}]{${NONCE_LENGTH}}$`).test(String(nonce))) return null
  return `${clean} 〔${nonce}${mac({ text: clean, puuid, partyId, nonce, team })}〕`
}

// Checks a chat message body against the sender's puuid (as set by the chat
// server) and the lobby's partyId. ok false carries a reason.
export function verifyLine({ body, fromPuuid, partyId }) {
  if (!present(fromPuuid) || !present(partyId)) return { ok: false, reason: 'missing-input' }
  const match = CODE_AT_END.exec(String(body == null ? '' : body).trim())
  if (!match) return { ok: false, reason: 'no-code' }
  const text = match[1]
  if (text !== text.trim() || !text) return { ok: false, reason: 'bad-text' }
  const nonce = match[2].slice(0, NONCE_LENGTH)
  const code = match[2].slice(NONCE_LENGTH)
  for (const team of [1, 2]) {
    if (mac({ text, puuid: fromPuuid, partyId, nonce, team }) === code) return { ok: true, text, nonce, team }
  }
  return { ok: false, reason: 'bad-code' }
}
