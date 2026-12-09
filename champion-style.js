// Frontline or ranged: reads each champion's attack type from the client's game
// data and tells which side a player's recent games lean to. playStyle is pure;
// createChampionStyles uses only the fetchFn it is given.

import { t } from './i18n.js'
import { kdaRatio } from './rating.js'

export const MIN_KNOWN_GAMES = 3
export const FRONT_SHARE = 0.6
export const RANGED_SHARE = 0.4

// { style: 'front' | 'ranged' | 'mixed' | null, meleeShare, known }. champions
// is { [championId]: games }; attackTypeOf(id) is 'melee', 'ranged' or
// anything else for unknown. Fewer than MIN_KNOWN_GAMES known games: no style.
export function playStyle(champions, attackTypeOf) {
  let known = 0
  let melee = 0
  for (const [id, count] of Object.entries(champions || {})) {
    const type = attackTypeOf(id)
    if (type !== 'melee' && type !== 'ranged') continue
    known += count
    if (type === 'melee') melee += count
  }
  const meleeShare = known > 0 ? melee / known : null
  if (known < MIN_KNOWN_GAMES) return { style: null, meleeShare, known }
  const style = meleeShare >= FRONT_SHARE ? 'front' : meleeShare <= RANGED_SHARE ? 'ranged' : 'mixed'
  return { style, meleeShare, known }
}

const STYLE_KEYS = { front: 'styleFront', ranged: 'styleRanged', mixed: 'styleMixed' }

// What the lobby shows beside a rating: { kda: '3.4' | null, style, styleText, meleeShare, known }.
// info is a ratings entry; typeOf(championId) the loaded attack type.
export function playerMeta(info, typeOf) {
  const rt = info && info.state === 'ready' ? info.rating : null
  const ratio = rt ? kdaRatio(rt.kda) : null
  const ps = rt && rt.champions ? playStyle(rt.champions, typeOf || (() => undefined)) : { style: null, meleeShare: null, known: 0 }
  return {
    kda: ratio === null ? null : ratio.toFixed(1),
    style: ps.style,
    styleText: ps.style ? t(STYLE_KEYS[ps.style]) : null,
    meleeShare: ps.meleeShare,
    known: ps.known
  }
}

// Tooltip lines for the KDA and the play style; [] when nothing is known.
export function metaTitleLines(info, typeOf) {
  const rt = info && info.state === 'ready' ? info.rating : null
  const lines = []
  if (rt && rt.kda && rt.kda.games > 0) {
    const g = rt.kda.games
    const avg = n => (n / g).toFixed(1)
    lines.push(t('kdaTitle', { k: avg(rt.kda.kills), d: avg(rt.kda.deaths), a: avg(rt.kda.assists) }))
  }
  const meta = playerMeta(info, typeOf)
  if (meta.style) {
    const front = Math.round(meta.meleeShare * 100)
    lines.push(t('styleTitle', { front, ranged: 100 - front, n: meta.known }))
  }
  return lines
}

const CHAMPION_PATH = id => `/lol-game-data/assets/v1/champions/${id}.json`

// Pengu's DataStore keeps the id -> type table, so later client starts read no champion files.
export const TYPES_KEY = 'lobby-buddy/champion-types'
// The key from when the plugin was called room-shuffle; read once, never removed.
export const LEGACY_TYPES_KEY = 'room-shuffle/champion-types'

// store is optional ({ get, set }, like the one the settings use).
export function createChampionStyles({ fetchFn, concurrency = 4, store }) {
  const types = new Map()
  const pending = new Set()
  try {
    const isObject = v => v && typeof v === 'object' && !Array.isArray(v)
    let saved = store && store.get(TYPES_KEY)
    if (!isObject(saved)) {
      const legacy = store && store.get(LEGACY_TYPES_KEY)
      if (isObject(legacy)) {
        // First start after the rename: carry the old table over.
        saved = legacy
        try {
          store.set(TYPES_KEY, legacy)
        } catch (e) {
          console.warn('[lobby-buddy] champion types migration failed', e)
        }
      }
    }
    if (isObject(saved)) {
      for (const [id, type] of Object.entries(saved)) if (type === 'melee' || type === 'ranged') types.set(String(id), type)
    }
  } catch (e) {
    console.warn('[lobby-buddy] champion types read failed', e)
  }
  // Stores only what was read successfully; a failed read leaves no entry.
  const save = () => {
    try {
      if (store) store.set(TYPES_KEY, Object.fromEntries(types))
    } catch (e) {
      console.warn('[lobby-buddy] champion types save failed', e)
    }
  }

  async function loadOne(id) {
    try {
      const response = await fetchFn(CHAMPION_PATH(id))
      if (!response || !response.ok) throw new Error('status ' + (response && response.status))
      const data = await response.json()
      const type = data && data.tacticalInfo && data.tacticalInfo.attackType
      if (type === 'melee' || type === 'ranged') {
        types.set(String(id), type)
        return true
      }
    } catch (e) {
      // Not cached: a later load tries again.
    }
    return false
  }

  // Reads the types of ids that are neither known nor being read; onChange()
  // runs after each type that arrived. Never rejects.
  async function load(ids, onChange) {
    const queue = [...new Set((ids || []).map(String))].filter(id => !types.has(id) && !pending.has(id))
    const before = types.size
    for (const id of queue) pending.add(id)
    const worker = async () => {
      while (queue.length) {
        const id = queue.shift()
        const ok = await loadOne(id)
        pending.delete(id)
        try {
          if (ok && onChange) onChange()
        } catch (e) {
          console.warn('[lobby-buddy] champion style listener failed', e)
        }
      }
    }
    const total = queue.length
    await Promise.all(Array.from({ length: Math.min(concurrency, total) }, worker))
    if (total > 0 && types.size !== before) save()
  }

  return { load, get: id => types.get(String(id)) }
}
