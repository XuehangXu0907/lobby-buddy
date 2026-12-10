// Match history for the Lobby Buddy plugin: fetches a player's matchmade ARAM
// Mayhem games (SGP first, local client as a fallback) and caches their rating.
// Uses only the fetchFn it is given; never touches window, document or fetch.

import { playerRating, MAYHEM_MODE, MATCHED_TYPE, RATING_GAMES } from './rating.js'
import { RECENT_CUSTOM_GAMES } from './variety.js'

const PAGE_SIZE = 50
// Only games from the last two months count (the user's choice, 2026-12-09).
// SGP history is read page by page (about 1 s each) until 50 matchmade Mayhem
// games, a game older than that, or at most 1000 games of any mode.
export const MAX_AGE_MS = 60 * 24 * 3600 * 1000
const MAX_HISTORY_GAMES = 1000
const CLIENT_LIST_END = 99
const DETAIL_CONCURRENCY = 4
const MAX_CACHED_GAMES = 1000

// A game the rating counts: matchmade ARAM Mayhem (see rating.js).
const isRated = game => !!game && game.gameMode === MAYHEM_MODE && game.gameType === MATCHED_TYPE
// Whether a game is known to be older than the cutoff (a game without a
// creation time is kept).
const isOld = (game, cutoff) => !!game && Number(game.gameCreation) < cutoff

// A short reason for the log: the error message without URLs, bearer values or
// the token itself (secret), so a log line never carries credentials.
function reasonOf(e, secret) {
  let text = String(e && e.message ? e.message : e)
  if (secret) text = text.split(secret).join('<token>')
  return text
    .replace(/https?:\/\/\S+/gi, '<url>')
    .replace(/Bearer\s+\S+/gi, 'Bearer <token>')
    .slice(0, 200)
}

// Runs fn over items with at most `limit` calls at once; results keep their order.
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

export function sgpBaseFrom(endpoint) {
  const match = /^https:\/\/player-preferences-([a-z0-9]+)\.pp\.sgp\.pvp\.net\/?$/i.exec(String(endpoint || ''))
  return match ? `https://${match[1]}-red.pp.sgp.pvp.net` : null
}

// Converts a client-API game to the SGP shape that gameScore reads.
export function fromClientGame(game) {
  const puuids = new Map()
  for (const identity of game.participantIdentities || []) {
    puuids.set(identity.participantId, identity.player && identity.player.puuid)
  }
  return {
    gameMode: game.gameMode,
    gameType: game.gameType,
    gameCreation: game.gameCreation,
    gameDuration: game.gameDuration,
    participants: (game.participants || []).map(p => {
      const stats = p.stats || {}
      return {
        puuid: puuids.get(p.participantId),
        teamId: p.teamId,
        win: stats.win,
        championId: p.championId,
        kills: stats.kills,
        deaths: stats.deaths,
        assists: stats.assists,
        totalDamageDealtToChampions: stats.totalDamageDealtToChampions,
        totalDamageTaken: stats.totalDamageTaken,
        timeCCingOthers: stats.timeCCingOthers,
        damageDealtToBuildings: stats.damageDealtToTurrets,
        totalMinionsKilled: stats.totalMinionsKilled,
        gameEndedInEarlySurrender: stats.gameEndedInEarlySurrender,
        teamEarlySurrendered: stats.teamEarlySurrendered
      }
    })
  }
}

async function getJson(fetchFn, url, init) {
  const response = await fetchFn(url, init)
  if (!response || !response.ok) throw new Error(`Request failed with status ${response && response.status}`)
  return response.json()
}

async function sgpGames(puuid, fetchFn, cutoff) {
  const { accessToken } = await getJson(fetchFn, '/entitlements/v1/token')
  try {
    const prefs = await getJson(fetchFn, '/lol-platform-config/v1/namespaces/PlayerPreferences')
    const base = sgpBaseFrom(prefs && prefs.ServiceEndpoint)
    if (!base || !accessToken) throw new Error('No match server available')
    const init = { headers: { Authorization: `Bearer ${accessToken}` } }
    const found = []
    for (let start = 0; start < MAX_HISTORY_GAMES; start += PAGE_SIZE) {
      const url = `${base}/match-history-query/v1/products/lol/player/${puuid}/SUMMARY?startIndex=${start}&count=${PAGE_SIZE}`
      const page = (await getJson(fetchFn, url, init)).games || []
      let reachedOld = false
      for (const entry of page) {
        if (!entry || !entry.json) continue
        if (isOld(entry.json, cutoff)) reachedOld = true
        else if (isRated(entry.json)) found.push(entry.json)
      }
      if (found.length >= RATING_GAMES || reachedOld || page.length < PAGE_SIZE) break
    }
    return found.slice(0, RATING_GAMES)
  } catch (e) {
    // An error from here may echo the request; never let the token out.
    throw new Error(reasonOf(e, accessToken))
  }
}

// One game's details in the SGP shape, or null when they cannot be read. With
// a cache (gameId -> promise) a game shared by several players is read once; a
// failed read leaves the cache so a later load tries it again.
function clientGame(id, fetchFn, cache) {
  if (cache && cache.has(id)) return cache.get(id)
  const promise = getJson(fetchFn, `/lol-match-history/v1/games/${id}`)
    .then(fromClientGame)
    .catch(() => {
      if (cache && cache.get(id) === promise) cache.delete(id)
      return null
    })
  if (cache) {
    if (cache.size >= MAX_CACHED_GAMES) cache.delete(cache.keys().next().value)
    cache.set(id, promise)
  }
  return promise
}

async function clientGames(puuid, fetchFn, cache, cutoff) {
  const list = await getJson(
    fetchFn,
    `/lol-match-history/v1/products/lol/${puuid}/matches?begIndex=0&endIndex=${CLIENT_LIST_END}`
  )
  const ids = ((list && list.games && list.games.games) || [])
    .filter(game => isRated(game) && !isOld(game, cutoff))
    .slice(0, RATING_GAMES)
    .map(game => game.gameId)
  const games = await mapLimit(ids, DETAIL_CONCURRENCY, id => clientGame(id, fetchFn, cache))
  return games.filter(Boolean)
}

// options.gameCache: a Map shared between calls so client-API game details
// are fetched once per gameId; options.now: the clock (Date.now).
export async function fetchMayhemGames(puuid, fetchFn, options = {}) {
  const cutoff = (options.now || Date.now)() - MAX_AGE_MS
  try {
    return { games: await sgpGames(puuid, fetchFn, cutoff), source: 'sgp' }
  } catch (e) {
    console.warn('[lobby-buddy] match server not used, reading client history:', reasonOf(e))
    return { games: await clientGames(puuid, fetchFn, options.gameCache, cutoff), source: 'client' }
  }
}

export function createRatings({ fetchFn, now = Date.now, ttlMs = 1800000, concurrency = 4 }) {
  const entries = new Map()
  const gameCache = new Map()

  async function loadOne(puuid) {
    try {
      const { games, source } = await fetchMayhemGames(puuid, fetchFn, { gameCache, now })
      entries.set(puuid, { state: 'ready', rating: playerRating(games, puuid), source, at: now() })
    } catch (e) {
      console.warn('[lobby-buddy] rating failed for a player:', reasonOf(e))
      entries.set(puuid, { state: 'failed', at: now() })
    }
  }

  function needsLoad(puuid) {
    const entry = entries.get(puuid)
    if (!entry || entry.state === 'failed') return true
    return entry.state === 'ready' && now() - entry.at >= ttlMs
  }

  async function load(puuids, onChange) {
    const queue = [...new Set(puuids)].filter(needsLoad)
    for (const puuid of queue) {
      const previous = entries.get(puuid)
      // Keep a stale rating visible while it refreshes.
      entries.set(puuid, previous && previous.state === 'ready' ? { ...previous, refreshing: true } : { state: 'loading' })
    }
    const worker = async () => {
      while (queue.length) {
        const puuid = queue.shift()
        await loadOne(puuid)
        if (onChange) onChange()
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker))
  }

  function get(puuid) {
    const entry = entries.get(puuid)
    if (!entry) return undefined
    const { state, rating, source } = entry
    return rating ? { state, rating, source } : { state }
  }

  return { load, get, gameCache }
}

const TEAMS_TTL_MS = 300000
const teamsCache = new Map()

// Test helper: forgets the cached custom team lists.
export function clearTeamsCache() {
  teamsCache.clear()
}

// The player's most recent custom games (the newest RECENT_CUSTOM_GAMES) as
// [{ at, teams: [[puuid...], [puuid...]] }], newest first (team 100, team
// 200). Read from the client's match history; the result is cached for 5
// minutes. A failure gives [] and is not cached.
// options.gameCache: the Map shared with createRatings; options.now: clock.
export async function recentCustomTeams(puuid, fetchFn, options = {}) {
  const now = options.now || Date.now
  const hit = teamsCache.get(puuid)
  if (hit && now() - hit.at < TEAMS_TTL_MS) return hit.games
  try {
    const list = await getJson(
      fetchFn,
      `/lol-match-history/v1/products/lol/${puuid}/matches?begIndex=0&endIndex=${CLIENT_LIST_END}`
    )
    const entries = ((list && list.games && list.games.games) || [])
      .filter(g => g && g.gameType === 'CUSTOM_GAME' && Number.isFinite(Number(g.gameCreation)))
      .sort((a, b) => b.gameCreation - a.gameCreation)
      .slice(0, RECENT_CUSTOM_GAMES)
    const details = await mapLimit(entries, DETAIL_CONCURRENCY, e => clientGame(e.gameId, fetchFn, options.gameCache))
    const games = []
    details.forEach((detail, i) => {
      if (!detail) return
      const team = id => [
        ...new Set(detail.participants.filter(p => p.teamId === id && p.puuid).map(p => p.puuid))
      ]
      const teams = [team(100), team(200)]
      if (teams[0].length + teams[1].length < 2) return
      games.push({ at: Number(detail.gameCreation) || entries[i].gameCreation, teams })
    })
    teamsCache.set(puuid, { at: now(), games })
    return games
  } catch (e) {
    console.warn('[lobby-buddy] custom game history failed:', reasonOf(e))
    return []
  }
}
