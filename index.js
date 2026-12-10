// Pure, DOM-free logic for the Lobby Buddy plugin.
// Nothing here may touch window, document or fetch at module top level.

import { blueCountOptions, teamAverageOf } from './balance.js'
import { createRatings, recentCustomTeams } from './history.js'
import { ratingTone } from './rating.js'
import { variedSplit, pairWeights, withSentSplits } from './variety.js'
import { createSettings } from './settings.js'
import { createAutoSwitch, parseTeamLine } from './autoswitch.js'
import { signLine, newNonce } from './post-code.js'
import { createShuffleLock, guardShuffle } from './shuffle-lock.js'
import { startTools } from './tools.js'
import { startSettingsButton, BUTTON_ID, POPOVER_ID } from './settings-ui.js'
import { startActionButtons, ACTIONS_ID } from './action-buttons.js'
import { startShufflePreview, PREVIEW_ID } from './shuffle-preview.js'
import { startPlayerSearch, parseRiotId, lookupPlayer, invitePlayer, buildSearchView, SEARCH_ID, SEARCH_INLINE_ID } from './player-search.js'
import { badgeView, startLobbyBadges } from './lobby-badges.js'
import { startChampSelectRates, createRatesFeed } from './champ-select-rates.js'
import { createChampionStyles } from './champion-style.js'
import { createChampionNames } from './champion-picks.js'
import { startSlotMarks, slotMarks } from './slot-marks.js'
import { startRatingCard } from './rating-card.js'
import { startDragGuard } from './window-drag.js'
import { startLegacyGuard } from './legacy-guard.js'
import { checkForUpdate, isUpdateStillNeeded } from './update-check.js'
import { startDiskWatch } from './disk-version.js'
import { t, pickLanguage, setLanguage, resolveLanguage, onLanguageChange } from './i18n.js'

// Shown in the settings popover; package.ps1 names the release zip after it.
export const VERSION = '1.5.2'

function toPlayer(member, team) {
  return {
    puuid: member.puuid,
    summonerId: member.summonerId,
    team,
    level: member.summonerLevel,
    fallbackName: member.summonerName || member.summonerInternalName || ''
  }
}

export function readRoster(lobby) {
  const config = lobby && lobby.gameConfig
  if (!config || config.isCustom !== true) return null
  const humans = (list, team) =>
    (list || []).filter(m => !m.isBot).map(m => toPlayer(m, team))
  const bots = list => (list || []).filter(m => m.isBot).length
  const seatsOf = (list, team) => (list || []).map(m => (m.isBot ? null : toPlayer(m, team)))
  return {
    lobbyKey: lobby.partyId,
    players: [...humans(config.customTeam100, 'blue'), ...humans(config.customTeam200, 'red')],
    // Each team in seat order with a bot seat as null: the custom lobby rows show
    // the members in this order.
    seats: { blue: seatsOf(config.customTeam100, 'blue'), red: seatsOf(config.customTeam200, 'red') },
    spectators: humans(config.customSpectators, 'spectator'),
    bots: { blue: bots(config.customTeam100), red: bots(config.customTeam200) },
    teamSize: config.maxTeamSize || 5
  }
}

// Shuffles the players into two teams. Bots stay where they are, so each side
// gets as many players as evens out the team sizes, bots included, without
// going past the seats the bots leave free. With an odd total a random side
// gets the extra seat.
export function shuffleTeams(puuids, random, seats = {}) {
  const ids = [...puuids]
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
  }
  const botCount = ((seats.bots && seats.bots.blue) || 0) + ((seats.bots && seats.bots.red) || 0)
  const options = blueCountOptions(ids.length, seats)
  // The extra seat goes to a random side; draw even if the options collapse.
  const extraToBlue = (ids.length + botCount) % 2 === 1 && random() < 0.5
  const blueCount = extraToBlue ? options[options.length - 1] : options[0]
  return { blue: ids.slice(0, blueCount), red: ids.slice(blueCount) }
}

export function comparePlacement(players, result) {
  const current = new Map()
  for (const p of players) {
    if (p.team === 'blue' || p.team === 'red') current.set(p.puuid, p.team)
  }
  const wanted = new Map()
  for (const id of result.blue) wanted.set(id, 'blue')
  for (const id of result.red) wanted.set(id, 'red')

  const outdated =
    current.size !== wanted.size || [...wanted.keys()].some(id => !current.has(id))
  const status = {}
  for (const [id, team] of wanted) {
    status[id] = current.get(id) === team ? 'ok' : 'move'
  }
  const allInPlace = !outdated && Object.values(status).every(s => s === 'ok')
  return { status, outdated, allInPlace }
}

// One short chat line per team. Riot ID tags are dropped unless two people in
// the lobby share the same name, so the lines stay easy to read in the lobby
// chat. others: full names of everyone in the lobby outside the result (for
// example spectators); a bare name must not match one of them by mistake.
export function formatChatMessages(result, nameOf, others) {
  const shortName = full => String(full).split('#')[0]
  const all = [...result.blue, ...result.red].map(nameOf).concat(Array.isArray(others) ? others : [])
  const counts = new Map()
  for (const full of all) counts.set(shortName(full), (counts.get(shortName(full)) || 0) + 1)
  const label = id => {
    const full = nameOf(id)
    return counts.get(shortName(full)) > 1 ? full : shortName(full)
  }
  const lines = []
  // The line follows the sender's language; autoswitch.js reads every language.
  // Names are numbered, 1. a 2. b: the user found that easier to read than
  // names joined by 、 after the team average, which the line no longer has.
  const line = (team, ids) =>
    t('chatLine', { team, names: ids.map((id, i) => `${i + 1}. ${label(id)}`).join(' ') })
  if (result.blue.length) lines.push(line(t('chatTeam1'), result.blue))
  if (result.red.length) lines.push(line(t('chatTeam2'), result.red))
  return lines
}

// Signs each team line (one nonce for the whole send); null when the sender's
// puuid or the lobby's partyId is missing, so nothing unsigned is ever posted.
export function signTeamLines(lines, { puuid, partyId, random }) {
  if (!puuid || !partyId) return null
  const nonce = newNonce(random)
  const signed = []
  for (const text of lines) {
    const line = parseTeamLine(text)
    if (!line) return null
    const out = signLine({ text, puuid, partyId, nonce, team: line.team === 'blue' ? 1 : 2 })
    if (!out) return null
    signed.push(out)
  }
  return signed
}

const shortOf = full => String(full).split('#')[0]

// Normalizes a split to [{ team, ref }]: ref is a puuid for a local result
// ({ blue, red }) or a name as posted for a plan read from the chat
// ({ team1, team2 }).
function splitEntries(split) {
  const entries = []
  if (!split) return entries
  const add = (team, list, kind) => {
    for (const ref of Array.isArray(list) ? list : []) entries.push({ team, ref, kind })
  }
  add('blue', split.blue, 'puuid')
  add('red', split.red, 'puuid')
  add('blue', split.team1, 'name')
  add('red', split.team2, 'name')
  return entries
}

// The players of the split who are in the lobby now (seat or spectators) but not
// on the team the split gives them, in split order, as [{ name, team }]. Names
// have the form the team lines post: short, or with #tag when two people in the
// lobby share a game name. A split of puuids matches by puuid; a plan from the
// chat matches by the posted name (the full name first, then a short name that
// only one member has), so equal game names with different tags never mix up.
export function pendingMoves(split, roster, nameOf) {
  return matchMisplaced(split, roster, nameOf).map(({ name, team }) => ({ name, team }))
}

// The seated players (not spectators) the split puts on the other team, as
// [{ puuid, summonerId, team }] with the team they should be on. Shares its
// matching with pendingMoves.
export function wrongTeamPlayers(split, roster, nameOf) {
  return matchMisplaced(split, roster, nameOf)
    .filter(m => m.member.team === 'blue' || m.member.team === 'red')
    .map(m => ({ puuid: m.member.puuid, summonerId: m.member.summonerId, team: m.team }))
}

function matchMisplaced(split, roster, nameOf) {
  if (!roster) return []
  const members = [...roster.players, ...roster.spectators]
  const fulls = new Map(members.map(m => [m.puuid, String(nameOf(m.puuid))]))
  const shortCounts = new Map()
  for (const full of fulls.values()) shortCounts.set(shortOf(full), (shortCounts.get(shortOf(full)) || 0) + 1)
  const labelOf = member => {
    const full = fulls.get(member.puuid)
    return shortCounts.get(shortOf(full)) > 1 ? full : shortOf(full)
  }
  const findByName = name => {
    const exact = members.filter(m => fulls.get(m.puuid) === name)
    if (exact.length === 1) return exact[0]
    if (exact.length > 1) return null
    const short = members.filter(m => shortOf(fulls.get(m.puuid)) === name)
    return short.length === 1 ? short[0] : null
  }
  const moves = []
  const seen = new Set()
  for (const { team, ref, kind } of splitEntries(split)) {
    const member = kind === 'puuid' ? members.find(m => m.puuid === ref) : findByName(String(ref))
    if (!member || member.team === team || seen.has(member.puuid)) continue
    seen.add(member.puuid)
    moves.push({ member, name: kind === 'name' ? String(ref) : labelOf(member), team })
  }
  return moves
}

// What a team post newly read from the lobby chat does to this client's own
// shuffle. The newest verified post is the plan for everyone in the lobby, so a
// post by anyone else (someone shuffled again on their client) drops the local
// result and an open preview's candidate: seat marks, wrong-team tags and
// reminders then follow that post. Our own post says what the result says and
// keeps it; so does a null plan (lobby left or changed, handled elsewhere).
// local is { result, candidate }; returns the new { result, candidate }.
export function afterNewPlan(plan, local, myPuuid) {
  if (!plan) return local
  if (myPuuid && plan.sender === myPuuid) return local
  return { result: null, candidate: null }
}

// The split a reminder and the lobby's seat marks are based on: the local result while it is current,
// otherwise the plan read from the chat for this lobby, otherwise null.
export function reminderSplit(result, teamPlan, roster) {
  if (!roster) return null
  if (result && !comparePlacement(roster.players, result).outdated) return result
  return teamPlan && teamPlan.lobbyKey === roster.lobbyKey ? teamPlan : null
}

// One chat line naming who should move where. It must never parse as a team line.
export function reminderText(moves) {
  const parts = (moves || []).map(m =>
    t('reminderMove', { name: m.name, team: t(m.team === 'blue' ? 'chatTeam1' : 'chatTeam2') })
  )
  return t('reminderLine', { moves: parts.join(t('reminderSep')) })
}

// A flag that stays on for ms after start(); onChange fires on every change.
export function createCooldown(ms, onChange, setTimer = setTimeout) {
  let active = false
  return {
    get active() {
      return active
    },
    start() {
      active = true
      onChange()
      setTimer(() => {
        active = false
        onChange()
      }, ms)
    }
  }
}

// A client subscription also delivers events of deeper paths (for the lobby:
// /members, /invitations, ...). Returns the data for the observed path itself,
// null when it was deleted, and undefined for any other event, which callers ignore.
export function eventPayload(event, path) {
  if (!event || event.uri !== path) return undefined
  return event.eventType === 'Delete' ? null : event.data
}

export function clampPosition(position, view, size) {
  const clamp = (value, max) => Math.min(Math.max(0, value), Math.max(0, max))
  return {
    left: clamp(position.left, view.width - size.width),
    top: clamp(position.top, view.height - 30)
  }
}

export function displayName(summoner, fallbackName) {
  if (summoner && summoner.gameName) {
    return summoner.tagLine ? `${summoner.gameName}#${summoner.tagLine}` : summoner.gameName
  }
  return fallbackName || t('unknownPlayer')
}

export function findLobbyConversation(conversations) {
  return conversations.find(c => c.type === 'customGame') || null
}

export function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// Average rating of a team, or null unless every member has a ready rating (see balance.js).
export { teamAverageOf }

export function cryptoRandom() {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32
}

// ---------------------------------------------------------------------------
// Pengu glue. Everything below runs only after init()/load() are called by the
// loader, never at import time.
// ---------------------------------------------------------------------------

const NO_LOBBY = Symbol('no-lobby')
const LOBBY_PATH = '/lol-lobby/v2/lobby'
const PHASE_PATH = '/lol-gameflow/v1/gameflow-phase'
const FLOW_PATH = '/lol-gameflow/v1/session'
const CHAT_PATH = '/lol-chat/v1/conversations'

let roster = null
let result = null
// The shuffle candidate shown in the preview box until it is confirmed or dropped.
let candidate = null
// How many past custom games the candidate was checked against.
let candidateHistory = 0
let preview = null
// The player search: { text, key, phase: 'idle' | 'needTag' | 'searching' | 'notFound' | 'failed' | 'found', player }.
const IDLE_SEARCH = { text: '', key: '', phase: 'idle', player: null }
let search = IDLE_SEARCH
let searchPopup = null
let searchSeq = 0
let searchLobbyKey = null
let lobbyMembers = new Set()
// puuid -> when this session sent (or started sending) an invite; see isInvited.
const invitedAt = new Map()
// How long the button says Invited before it offers Invite again (a declined or expired invite can be resent).
export const INVITED_MS = 15000
let invitedTimer = null
let inviting = false
let shuffling = false
// Custom games read from the client, and the splits this plugin sent (newest last).
let historyGames = []
const sentSplits = []
const MAX_SENT_SPLITS = 10
let historyFetch = null
let lobbyKey = NO_LOBBY
let actions = null
let phase = null
let sending = false
let sawLobbyEvent = false
let sawPhaseEvent = false
let ratings = null
let settings = null
let ratingsKey = null
let autoSwitch = null
// The team plan read from the lobby chat: { lobbyKey, team1, team2, sender } or null.
let teamPlan = null
// This client's puuid once it has posted teams (to tell its own posts from others').
let myPuuid = null
const remindCooldown = createCooldown(5000, () => render())
// Nobody shuffles for 20 s after a split was posted to the lobby chat.
const shuffleLock = createShuffleLock({ onChange: () => render() })
let pluginSocket = null
const names = new Map()
const pendingNames = new Set()

function toastError(message) {
  try {
    if (window.Toast && window.Toast.error) window.Toast.error(message)
  } catch (e) {
    console.warn('[lobby-buddy] toast failed', e)
  }
}

function toastSuccess(message) {
  try {
    if (window.Toast && window.Toast.success) window.Toast.success(message)
  } catch (e) {
    console.warn('[lobby-buddy] toast failed', e)
  }
}

// Warning toast; the client's Toast may have no warning, then it is an error.
function toastWarning(message) {
  try {
    if (!window.Toast) return
    if (window.Toast.warning) window.Toast.warning(message)
    else if (window.Toast.error) window.Toast.error(message)
  } catch (e) {
    console.warn('[lobby-buddy] toast failed', e)
  }
}

// Auto switch status as a toast (the panel that showed it is gone): moves are
// successes, waiting is a warning, a failed move an error; null says nothing.
export function notifyAutoStatus(status) {
  if (status === 'moved-blue') toastSuccess(t('autoMovedBlue'))
  else if (status === 'moved-red') toastSuccess(t('autoMovedRed'))
  else if (status === 'waiting') toastWarning(t('autoWaiting'))
  else if (status === 'failed') toastError(t('autoFailed'))
}

// Messages already warned about, by key (message id).
const ignoredSeen = new Set()

// onIgnored of the auto switch: one warning toast per ignored message.
export function notifyIgnored(value, key) {
  if (!value) return
  const id = key == null ? '' : String(key)
  if (ignoredSeen.has(id)) return
  ignoredSeen.add(id)
  toastWarning(t('toastIgnoredPost'))
}

// A newer release found by the update check; the settings popover shows it.
let updateInfo = null
let updateToasted = false
// A newer copy already on disk (LoL Plugin Manager updated the files); a reload runs it.
let downloaded = null

// This file as Pengu serves it (https://plugins/lobby-buddy/index.js); read back to see a newer copy on disk.
export const SELF_URL = new URL('./index.js', import.meta.url).href

// One toast per client start for a newer release, unless that release is already on disk.
export function notifyUpdate(info) {
  if (!info || !info.latest) return
  updateInfo = info
  if (updateToasted || !isUpdateStillNeeded(info, downloaded)) return
  updateToasted = true
  toastWarning(t('toastUpdate', { v: info.latest }))
}

// A newer version on disk: the gear's popover offers Reload (startDiskWatch tells each version once).
export function notifyDownloaded(version) {
  downloaded = version
  toastSuccess(t('toastDownloaded', { v: version }))
}

// Reloading the client UI is safe at home and in a lobby, never in a queue, champ select or a game.
export function canReload(flowPhase) {
  return flowPhase == null || flowPhase === 'None' || flowPhase === 'Lobby'
}

function reloadForUpdate() {
  if (!canReload(phase)) {
    toastWarning(t('reloadLater'))
    return
  }
  try {
    if (typeof window.reloadClient === 'function') window.reloadClient()
    else window.location.reload()
  } catch (e) {
    console.warn('[lobby-buddy] reload failed', e)
  }
}

// Every 10 minutes: has LoL Plugin Manager put a newer copy on disk?
export function startDiskCheck() {
  try {
    startDiskWatch({
      fetchFn: (url, init) => window.fetch(url, init),
      url: SELF_URL,
      current: VERSION,
      onNewer: notifyDownloaded,
      store: window.DataStore
    })
  } catch (e) {
    console.warn('[lobby-buddy] disk check failed', e)
  }
}

// Once, 10 s after load: ask GitHub for the latest version (at most daily, see update-check.js).
export function startUpdateCheck() {
  const timer = setTimeout(async () => {
    try {
      const info = await checkForUpdate({
        fetchFn: (url, init) => window.fetch(url, init),
        store: window.DataStore,
        now: Date.now,
        current: VERSION
      })
      if (info) notifyUpdate(info)
    } catch (e) {
      console.warn('[lobby-buddy] update check failed', e)
    }
  }, 10000)
  if (timer && timer.unref) timer.unref()
}

function allMembers() {
  return roster ? [...roster.players, ...roster.spectators] : []
}

function nameOf(puuid) {
  if (names.has(puuid)) return names.get(puuid)
  const member = allMembers().find(m => m.puuid === puuid)
  return displayName(null, member && member.fallbackName)
}

// The member's loaded name, or '' while it is unknown (unlike nameOf, which
// falls back to a placeholder text).
function knownName(puuid) {
  if (names.has(puuid)) return names.get(puuid)
  const member = allMembers().find(m => m.puuid === puuid)
  return member && member.fallbackName ? member.fallbackName : ''
}

async function resolveName(member) {
  if (names.has(member.puuid) || pendingNames.has(member.puuid)) return
  pendingNames.add(member.puuid)
  try {
    const res = await fetch('/lol-summoner/v2/summoners/puuid/' + member.puuid)
    if (res.ok) {
      const summoner = await res.json()
      // Cache only a real name so a later lobby event can retry a fallback.
      if (summoner && summoner.gameName) {
        names.set(member.puuid, displayName(summoner, member.fallbackName))
        render()
      }
    }
  } catch (e) {
    console.warn('[lobby-buddy] name lookup failed', e)
  } finally {
    pendingNames.delete(member.puuid)
  }
}

// Everyone in the lobby, of either kind (members and the custom team lists), as a Set of puuids.
export function lobbyPuuids(lobby) {
  const config = (lobby && lobby.gameConfig) || {}
  const lists = [lobby && lobby.members, config.customTeam100, config.customTeam200, config.customSpectators]
  const out = new Set()
  for (const list of lists) for (const m of list || []) if (m && m.puuid && !m.isBot) out.add(m.puuid)
  return out
}

// Whether an invite to puuid was recorded less than ttl ms ago.
export function isInvited(invited, puuid, now, ttl = INVITED_MS) {
  const at = invited.get(puuid)
  return at !== undefined && now - at < ttl
}

function clearSearch() {
  searchSeq += 1
  search = IDLE_SEARCH
  invitedAt.clear()
  inviting = false
  if (searchPopup) searchPopup.reset()
}

function renderSearch() {
  if (!searchPopup || !searchPopup.open) return
  const player = search.player
  searchPopup.show(
    buildSearchView(search, {
      info: player && ratings ? ratings.get(player.puuid) : undefined,
      typeOf: id => (championStyles ? championStyles.get(id) : undefined),
      inLobby: Boolean(player) && lobbyMembers.has(player.puuid),
      invited: Boolean(player) && isInvited(invitedAt, player.puuid, Date.now()),
      inviting
    })
  )
}

function openSearch() {
  // One popup at a time: the shuffle preview gives way.
  candidate = null
  if (searchPopup) searchPopup.show({ html: '', invite: { label: '', disabled: true } })
  render()
  renderSearch()
}

async function onSearch(text) {
  const riotId = parseRiotId(text)
  const key = riotId ? (riotId.gameName + '#' + riotId.tagLine).toLowerCase() : ''
  if (key && key === search.key && (search.phase === 'found' || search.phase === 'searching')) return
  const seq = ++searchSeq
  if (!riotId) {
    search = { text, key: '', phase: String(text).trim() ? 'needTag' : 'idle', player: null }
    renderSearch()
    return
  }
  search = { text, key, phase: 'searching', player: null }
  renderSearch()
  let player = null
  try {
    player = await lookupPlayer(fetchWithTimeout(15000), riotId)
  } catch (e) {
    console.warn('[lobby-buddy] player search failed', e)
    if (seq === searchSeq) {
      search = { text, key, phase: 'failed', player: null }
      renderSearch()
    }
    return
  }
  if (seq !== searchSeq) return
  if (!player) {
    search = { text, key, phase: 'notFound', player: null }
    renderSearch()
    return
  }
  search = { text, key, phase: 'found', player }
  renderSearch()
  if (!ratings) return
  const ids = [player.puuid]
  ratings
    .load(ids, onRatingsChanged)
    .then(() => {
      onRatingsChanged()
      loadStyles(ids, onRatingsChanged)
    })
    .catch(e => console.warn('[lobby-buddy] search rating load failed', e))
}

async function doInvite() {
  const player = search.player
  if (!player || inviting || isInvited(invitedAt, player.puuid, Date.now()) || lobbyMembers.has(player.puuid)) return
  // Recorded before the request runs: a second click or a new search cannot invite twice.
  let stamp = Date.now()
  invitedAt.set(player.puuid, stamp)
  inviting = true
  renderSearch()
  try {
    if (player.summonerId === undefined || player.summonerId === null) throw new Error('no summoner id')
    await invitePlayer(fetchWithTimeout(15000), player.summonerId)
    toastSuccess(t('toastInvited', { name: player.gameName }))
    // The wait counts from the moment the invite went out.
    if (invitedAt.get(player.puuid) === stamp) invitedAt.set(player.puuid, (stamp = Date.now()))
    // The Invite button comes back when the wait is over.
    if (invitedTimer !== null) clearTimeout(invitedTimer)
    invitedTimer = setTimeout(() => {
      invitedTimer = null
      renderSearch()
    }, INVITED_MS + 50)
    if (invitedTimer && invitedTimer.unref) invitedTimer.unref()
  } catch (e) {
    console.warn('[lobby-buddy] invite failed', e)
    // A failed request is no invite.
    if (invitedAt.get(player.puuid) === stamp) invitedAt.delete(player.puuid)
    toastError(t('toastInviteFailed'))
  } finally {
    inviting = false
    renderSearch()
  }
}

// The local player's puuid from the lobby data, or null.
export function localPuuidOf(lobby) {
  const local = lobby && lobby.localMember
  return (local && local.puuid) || null
}

function onLobby(lobby) {
  const partyKey = lobby && lobby.partyId ? lobby.partyId : null
  // The friend records on the banners need to know who "you" are.
  myPuuid = localPuuidOf(lobby) || myPuuid
  lobbyMembers = lobbyPuuids(lobby)
  if (partyKey !== searchLobbyKey) {
    searchLobbyKey = partyKey
    clearSearch()
  }
  roster = readRoster(lobby)
  badgeMembers = readBadgeMembers(lobby)
  if (searchPopup) searchPopup.refresh()
  loadBadgeRatings()
  if (autoSwitch) autoSwitch.onLobby(roster, lobby)
  if (roster && autoSwitch && roster.lobbyKey !== lobbyKey) autoSwitch.readPlan()
  if (!roster) {
    shuffleLock.clear()
    result = null
    candidate = null
    lobbyKey = NO_LOBBY
    ratingsKey = null
  } else {
    if (roster.lobbyKey !== lobbyKey) {
      shuffleLock.clear()
      result = null
      candidate = null
      lobbyKey = roster.lobbyKey
      loadHistory().catch(e => console.warn('[lobby-buddy] history load failed', e))
    }
    allMembers().forEach(resolveName)
    loadRatings()
  }
  render()
}

// Members of a normal (matchmade) ARAM Mayhem lobby, or null for any other lobby.
export function readBadgeMembers(lobby) {
  const config = lobby && lobby.gameConfig
  if (!config || config.isCustom === true || config.gameMode !== 'KIWI') return null
  const members = (lobby.members || [])
    .filter(m => m && m.puuid && !m.isBot)
    .map(m => ({ puuid: m.puuid, summonerId: m.summonerId }))
  return members
}

// Reads the attack types of the champions in these players' ready ratings, then
// calls onChange() as each type arrives (to redraw what shows them).
function loadStyles(puuids, onChange) {
  if (!ratings || !championStyles) return
  const ids = new Set()
  for (const puuid of puuids) {
    const info = ratings.get(puuid)
    if (info && info.rating && info.rating.champions) {
      for (const id of Object.keys(info.rating.champions)) ids.add(id)
    }
  }
  if (ids.size) championStyles.load([...ids], onChange).catch(e => console.warn('[lobby-buddy] champion types failed', e))
}

// The puuids whose ratings the lobby banners need: none unless this is a
// normal Mayhem lobby (members not null) and Show ratings is on.
export function badgeIdsToLoad(members, shown) {
  return shown && members ? members.map(m => m.puuid) : null
}

// Loads the ratings shown on lobby banners, once per set of members (and not
// at all while Show ratings is off: switching it on loads them).
function loadBadgeRatings() {
  const ids = ratings ? badgeIdsToLoad(badgeMembers, ratingsShown(settings)) : null
  if (!ids) {
    badgeKey = null
    return
  }
  const key = [...ids].sort().join(',')
  if (key === badgeKey) return
  badgeKey = key
  // The champion icons' cards name the champion; the list is read once.
  if (championNames) championNames.load().then(ok => ok && onRatingsChanged())
  // Ratings that were already loaded raise no change: read their types too.
  ratings
    .load(ids, () => {
      onRatingsChanged()
      loadStyles(ids, onRatingsChanged)
    })
    .then(() => loadStyles(ids, onRatingsChanged))
    .catch(e => console.warn('[lobby-buddy] badge rating load failed', e))
  onRatingsChanged()
}

// Every rating or champion type that finishes loading, whoever started the load
// (a load skips what another one is already reading), redraws everything that
// shows them: row marks, lobby badges and the Find popup.
function onRatingsChanged() {
  try {
    if (marksView) marksView.tick()
    if (badges) badges.tick()
  } catch (e) {
    console.warn('[lobby-buddy] ratings refresh failed', e)
  }
  renderSearch()
}

// Loads ratings only when the set of human players changed since the last call.
function loadRatings() {
  if (!ratings || !roster) return
  const ids = roster.players.map(p => p.puuid)
  const key = [...ids].sort().join(',')
  if (key === ratingsKey) return
  ratingsKey = key
  const onRating = () => {
    render()
    onRatingsChanged()
    loadStyles(ids, onRatingsChanged)
  }
  // Ratings that were already loaded raise no change: read their types too.
  ratings
    .load(ids, onRating)
    .then(() => loadStyles(ids, onRatingsChanged))
    .catch(e => console.warn('[lobby-buddy] rating load failed', e))
  // The loads above marked entries as loading; show it now.
  render()
}

// fetch that gives up after timeoutMs, keeping the caller's init.
function fetchWithTimeout(timeoutMs) {
  return (url, init) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    return window.fetch(url, { ...(init || {}), signal: controller.signal }).finally(() => clearTimeout(timer))
  }
}

// What the buttons show: { shuffle, remind, find }, each { label, disabled, title }.
// Confirm lives in the preview box (see buildPreviewView).
export function buildActionState(state) {
  const { roster: r, result: res, nameOf: nameFn, sending: isSending } = state
  const moves = pendingMoves(reminderSplit(res, state.teamPlan, r), r, nameFn)
  const shuffleSeconds = Number.isFinite(state.shuffleLock) ? state.shuffleLock : 0
  return {
    shuffle: {
      label: shuffleSeconds > 0 ? t('shuffleLocked', { n: shuffleSeconds }) : t('shuffle'),
      // Not while a send is in flight: a new candidate would race the confirm.
      disabled: shuffleSeconds > 0 || Boolean(isSending),
      title: ''
    },
    remind: {
      label: t('remind'),
      disabled: !(moves.length && !isSending && !state.reminding),
      title: ''
    },
    find: { label: t('find'), disabled: false, title: '' }
  }
}

// The split as team name lists for the seat marks: a local result (puuids) is
// turned into the names a team line would post (short, with #tag only when two
// people in the lobby share a game name); a plan from the chat is returned as is.
export function splitNames(split, roster, nameOf) {
  if (!split || !roster) return null
  if (!Array.isArray(split.blue) && !Array.isArray(split.red)) return split
  const members = [...roster.players, ...roster.spectators]
  const present = new Set(members.map(m => m.puuid))
  const counts = new Map()
  for (const m of members) counts.set(shortOf(nameOf(m.puuid)), (counts.get(shortOf(nameOf(m.puuid))) || 0) + 1)
  const label = id => {
    const full = String(nameOf(id))
    return counts.get(shortOf(full)) > 1 ? full : shortOf(full)
  }
  const names = list => (Array.isArray(list) ? list : []).filter(id => present.has(id)).map(label)
  return { team1: names(split.blue), team2: names(split.red) }
}

// Seat marks for the client's team lists: the same split as the reminder (the
// local result while it is current, else the verified chat plan), or null.
export function slotMarksFor(res, plan, r, nameOf) {
  const split = reminderSplit(res, plan, r)
  return split ? slotMarks(splitNames(split, r, nameOf), r, nameOf) : null
}

// What the preview box shows: the two candidate teams, each { label, avg,
// avgTone, players: [{ name, text, tone }] } (avg null while a rating is missing), with their averages and
// ratings, and a note when past custom games were taken into account. Names
// keep the #tag only when two people in the lobby share a game name.
export function buildPreviewView(split, ratingInfo, nameOf, roster, historyCount) {
  const members = roster ? [...roster.players, ...roster.spectators] : []
  const counts = new Map()
  for (const m of members) counts.set(shortOf(nameOf(m.puuid)), (counts.get(shortOf(nameOf(m.puuid))) || 0) + 1)
  const label = id => {
    const full = String(nameOf(id))
    return counts.get(shortOf(full)) > 1 ? full : shortOf(full)
  }
  const team = (key, ids) => {
    const avg = teamAverageOf(ids, ratingInfo)
    return {
      label: t(key),
      avg: avg === null ? null : String(avg),
      avgTone: avg === null ? null : ratingTone(avg),
      players: ids.map(id => {
        const view = badgeView(ratingInfo(id), { bare: true })
        return { name: label(id), text: view.text, tone: view.tone }
      })
    }
  }
  return {
    teams: [team('team1', split.blue), team('team2', split.red)],
    note: historyCount > 0 ? t('previewNote', { n: historyCount }) : ''
  }
}

// The client sometimes replaces body's children with copies of themselves (same
// id and inline style, no listeners). Put the original back and drop the copies.
// Returns true when it re-attached; never throws into the client.
export function reattach(el, parent) {
  try {
    if (!el || el.isConnected) return false
    const doc = el.ownerDocument
    if (doc && el.id) {
      for (const other of Array.from(doc.querySelectorAll('[id="' + el.id + '"]'))) {
        if (other !== el) other.remove()
      }
    }
    parent.appendChild(el)
    return true
  } catch (e) {
    console.warn('[lobby-buddy] reattach failed', e)
    return false
  }
}

// The client's own language, and the one shown: the settings' choice, or the client's for 'auto'.
let clientLanguage = 'en'
let marksView = null
// Normal ARAM Mayhem lobby banners: the members, their ratings key, the glue.
let badgeMembers = null
let championStyles = null
let championNames = null
let badgeKey = null
let badges = null
// Champion select: whether this one is an ARAM Mayhem game (null until read,
// 'reading', 'mayhem' or 'other'), the feed of Hexdata's win and pick rates,
// and their glue.
let csMode = null
let csSeq = 0
let ratesFeed = null
let csRates = null

// Whether a gameflow session is an ARAM Mayhem game (matchmade or custom).
export function isMayhemFlow(flow) {
  const data = flow && flow.gameData
  const queue = data && data.queue
  return !!(queue && queue.gameMode === 'KIWI')
}

// The matchmade record of me and puuid as teammates, { games, wins }, from my
// loaded games (or, until they load, from theirs), or null when there is none.
// mine and theirs are ratings entries (see history.js).
export function togetherRecord(mine, theirs, me, puuid) {
  if (!me || !puuid || me === puuid) return null
  const matesOf = info => (info && info.state === 'ready' && info.rating && info.rating.mates) || null
  const record = matesOf(mine) ? matesOf(mine)[puuid] : matesOf(theirs) ? matesOf(theirs)[me] : null
  return record && record.games > 0 ? record : null
}

// The rating overlays (badges, row scores, team averages) can be switched off;
// the shuffle preview always shows them.
export const ratingsShown = s => !s || s.get('showRatings') !== false

function applyLanguage() {
  try {
    setLanguage(resolveLanguage(settings ? settings.get('language') : 'auto', clientLanguage))
  } catch (e) {
    console.warn('[lobby-buddy] language failed', e)
  }
}

function render() {
  if (!actions) return
  try {
    const inLobby = Boolean(roster) && (phase === 'Lobby' || phase == null)
    // A candidate is stale once someone joined or left, or the lobby view is gone.
    if (candidate && (!inLobby || comparePlacement(roster.players, candidate).outdated)) candidate = null
    const state = inLobby
      ? buildActionState({
            roster,
            result,
            candidate,
            nameOf,
            sending,
            teamPlan,
            reminding: remindCooldown.active,
            shuffleLock: shuffleLock.remaining()
          })
        : null
    actions.setState(state)
    if (preview) {
      if (candidate) {
        const info = id => (ratings ? ratings.get(id) : undefined)
        preview.show({
          ...buildPreviewView(candidate, info, nameOf, roster, candidateHistory),
          confirmDisabled: Boolean(sending)
        })
      } else {
        preview.close()
      }
    }
    // One popup at a time: a shown candidate closes the search.
    if (candidate && searchPopup && searchPopup.open) searchPopup.close()
    renderSearch()
  } catch (e) {
    console.warn('[lobby-buddy] render failed', e)
  }
}

// Resolves with fallback() when promise takes longer than ms or fails.
function withTimeout(promise, ms, fallback) {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(fallback()), ms)
    if (timer && typeof timer.unref === 'function') timer.unref()
    promise.then(
      value => {
        clearTimeout(timer)
        resolve(value)
      },
      () => {
        clearTimeout(timer)
        resolve(fallback())
      }
    )
  })
}

// Reads the current player's recent custom games (cached for a few minutes).
async function loadHistory() {
  const puuid = await currentPuuid()
  if (!puuid) return historyGames
  myPuuid = puuid
  if (!historyFetch) historyFetch = fetchWithTimeout(15000)
  historyGames = await recentCustomTeams(puuid, historyFetch, { gameCache: ratings ? ratings.gameCache : undefined })
  return historyGames
}

// Computes a new candidate and shows it in the preview box; result stays as it is.
async function shuffleNow() {
  if (!roster || shuffling || sending) return
  shuffling = true
  try {
    await withTimeout(loadHistory(), 2500, () => historyGames)
    if (!roster) return
    const ids = roster.players.map(p => p.puuid)
    const seats = { bots: roster.bots, teamSize: roster.teamSize }
    const info = id => (ratings ? ratings.get(id) : undefined)
    const anyReady = ids.some(id => {
      const i = info(id)
      return i && i.state === 'ready' && i.rating
    })
    const balance = settings ? settings.get('balance') : true
    const past = withSentSplits(historyGames, sentSplits)
    const split = variedSplit(
      ids,
      id => {
        const i = info(id)
        return i && i.rating ? i.rating.rating : 50
      },
      pairWeights(past),
      cryptoRandom,
      seats,
      { balance: Boolean(balance && anyReady) }
    )
    candidate = { blue: split.blue, red: split.red }
    candidateHistory = past.length
  } catch (e) {
    console.warn('[lobby-buddy] shuffle failed', e)
  } finally {
    shuffling = false
    render()
  }
}

// The only way a shuffle starts; it refuses while the lock holds.
export const doShuffle = guardShuffle(shuffleLock, shuffleNow, n => toastError(t('toastShuffleLocked', { n })))

// Confirm: the candidate becomes the result and is posted, signed, to the lobby chat.
async function doConfirm() {
  if (!roster || !candidate || sending) return
  const split = candidate
  result = { blue: [...split.blue], red: [...split.red] }
  if (!(await postSplit(result))) return
  sentSplits.push({ at: Date.now(), teams: [[...result.blue], [...result.red]] })
  if (sentSplits.length > MAX_SENT_SPLITS) sentSplits.shift()
  if (candidate === split) candidate = null
  if (preview) preview.close()
  render()
}

// Posts a split as one signed line per team; true when all went through.
async function postSplit(split) {
  if (!roster) return false
  // Snapshot the messages now so awaits cannot change what is posted.
  // Everyone else in the lobby counts for short-name clashes, spectators included.
  const inSplit = new Set([...split.blue, ...split.red])
  const others = allMembers().filter(m => !inSplit.has(m.puuid)).map(m => nameOf(m.puuid))
  const lines = formatChatMessages(split, nameOf, others)
  if (!lines.length) return false
  const partyId = roster.lobbyKey
  const puuid = await currentPuuid()
  if (puuid) myPuuid = puuid
  const signed = signTeamLines(lines, { puuid, partyId, random: cryptoRandom })
  if (!signed) {
    toastError(t('toastNoSignature'))
    return false
  }
  // Our own post locks at once, before the chat echo arrives.
  if (!(await postToLobbyChat(signed))) return false
  shuffleLock.postedAt(Date.now())
  return true
}

// The current summoner's puuid, or null when it cannot be read.
async function currentPuuid() {
  try {
    const res = await fetch('/lol-summoner/v1/current-summoner')
    const data = res.ok ? await res.json() : null
    return data && data.puuid ? data.puuid : null
  } catch (e) {
    console.warn('[lobby-buddy] summoner read failed', e)
    return null
  }
}

async function doRemind() {
  if (!roster || sending || remindCooldown.active) return
  const moves = pendingMoves(reminderSplit(result, teamPlan, roster), roster, nameOf)
  if (!moves.length) return
  const ok = await postToLobbyChat([reminderText(moves)])
  if (ok) remindCooldown.start()
}

// Posts the lines to the lobby chat in order; true when all went through.
async function postToLobbyChat(lines) {
  sending = true
  render()
  try {
    const res = await fetch('/lol-chat/v1/conversations')
    const list = res.ok ? await res.json() : []
    const conversation = findLobbyConversation(Array.isArray(list) ? list : [])
    if (!conversation) {
      toastError(t('toastNoChat'))
      return false
    }
    // One message per team, in order; stop at the first failure.
    for (const text of lines) {
      const post = await fetch(`/lol-chat/v1/conversations/${conversation.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'chat', body: text })
      })
      if (!post.ok) {
        toastError(t('toastSendFailed', { reason: post.status }))
        return false
      }
    }
    toastSuccess(t('toastSent'))
    return true
  } catch (e) {
    console.warn('[lobby-buddy] send failed', e)
    toastError(t('toastSendFailed', { reason: e && e.message ? e.message : e }))
    return false
  } finally {
    sending = false
    render()
  }
}

function onAction(name) {
  if (name === 'shuffle') doShuffle()
  else if (name === 'remind') doRemind()
  else if (name === 'find' && searchPopup) searchPopup.toggle()
}

function onPhase(value) {
  phase = typeof value === 'string' ? value : null
  followChampSelect()
  render()
}

async function readJson(path) {
  try {
    const res = await fetchWithTimeout(10000)(path)
    return res.ok ? await res.json() : null
  } catch (e) {
    return null
  }
}

// Entering champion select reads whether it is a Mayhem game, whose rates
// then show; leaving it takes them away.
function followChampSelect() {
  if (phase !== 'ChampSelect') {
    csSeq++
    csMode = null
    if (csRates) csRates.tick()
    return
  }
  if (csMode !== null) return
  csMode = 'reading'
  const seq = ++csSeq
  readJson(FLOW_PATH)
    .then(flow => {
      if (seq !== csSeq) return
      csMode = isMayhemFlow(flow) ? 'mayhem' : 'other'
      if (csMode === 'mayhem') {
        // The hover cards name the champions, and the pick cards are found by alias.
        if (championNames) championNames.load().then(ok => ok && csRates && csRates.tick())
        refreshChampionRates()
      }
      if (csRates) csRates.tick()
    })
    .catch(e => console.warn('[lobby-buddy] champ select read failed', e))
}

// Reads the published rates when today's are not loaded yet (at client start
// and on entering a Mayhem champion select, so a client left open gets the
// next day's).
function refreshChampionRates() {
  if (!ratesFeed) return
  ratesFeed.refresh().then(() => csRates && csRates.tick())
}

async function fetchInitialPhase() {
  try {
    const res = await fetch(PHASE_PATH)
    if (res.ok && !sawPhaseEvent) onPhase(await res.json())
  } catch (e) {
    console.warn('[lobby-buddy] phase fetch failed', e)
  }
}

async function fetchInitialLobby() {
  for (let attempt = 0; attempt < 15; attempt++) {
    try {
      const res = await fetch(LOBBY_PATH)
      const data = res.ok ? await res.json() : null
      // A socket event is newer than this snapshot.
      if (!sawLobbyEvent) onLobby(data)
      return
    } catch (e) {
      await new Promise(resolve => setTimeout(resolve, 2000))
    }
  }
}

export function init(context) {
  pluginSocket = context.socket
  try {
    context.socket.observe(LOBBY_PATH, event => {
      try {
        const lobby = eventPayload(event, LOBBY_PATH)
        if (lobby === undefined) return
        sawLobbyEvent = true
        onLobby(lobby)
      } catch (e) {
        console.warn('[lobby-buddy] lobby event failed', e)
      }
    })
    // Exception to exact-uri filtering: lobby chat messages arrive under
    // /lol-chat/v1/conversations/<id>/messages..., filtered inside autoswitch.
    context.socket.observe(CHAT_PATH, event => {
      try {
        if (autoSwitch) autoSwitch.onChatEvent(event)
      } catch (e) {
        console.warn('[lobby-buddy] chat event failed', e)
      }
    })
    context.socket.observe(PHASE_PATH, event => {
      try {
        const value = eventPayload(event, PHASE_PATH)
        if (value === undefined) return
        sawPhaseEvent = true
        onPhase(value)
      } catch (e) {
        console.warn('[lobby-buddy] phase event failed', e)
      }
    })
  } catch (e) {
    console.warn('[lobby-buddy] observe failed', e)
  }
}

// The client's locale (en_US, zh_TW, ...), once at load. Until it arrives the
// page's own lang is used; a failure keeps that. Never throws into the client.
async function loadClientLanguage() {
  try {
    const res = await fetchWithTimeout(15000)('/riotclient/region-locale')
    if (!res.ok) return
    const data = await res.json()
    if (data && typeof data.locale === 'string') {
      clientLanguage = pickLanguage(data.locale)
      applyLanguage()
    }
  } catch (e) {
    console.warn('[lobby-buddy] locale fetch failed', e)
  }
}

export function load() {
  try {
    try {
      clientLanguage = pickLanguage(document.documentElement && document.documentElement.lang)
      setLanguage(clientLanguage)
    } catch (e) {
      console.warn('[lobby-buddy] page language failed', e)
    }
    onLanguageChange(() => {
      render()
      // Marks, scores and tags would otherwise wait for their next 500 ms tick.
      try {
        if (marksView) marksView.tick()
      } catch (e) {
        console.warn('[lobby-buddy] slot marks refresh failed', e)
      }
    })
    try {
      settings = createSettings(window.DataStore)
    } catch (e) {
      console.warn('[lobby-buddy] settings failed', e)
      settings = createSettings(undefined)
    }
    applyLanguage()
    ratings = createRatings({ fetchFn: fetchWithTimeout(15000) })
    championStyles = createChampionStyles({ fetchFn: fetchWithTimeout(15000), store: window.DataStore })
    championNames = createChampionNames({ fetchFn: fetchWithTimeout(15000) })
    autoSwitch = createAutoSwitch({
      fetchFn: fetchWithTimeout(15000),
      onPlan: plan => {
        teamPlan = plan
        const next = afterNewPlan(plan, { result, candidate }, myPuuid)
        if (next.result === result && next.candidate === candidate) return
        result = next.result
        // render() closes the preview once the candidate is gone.
        candidate = next.candidate
        render()
      },
      onTeamPost: start => shuffleLock.postedAt(start),
      onIgnored: notifyIgnored,
      onStatus: notifyAutoStatus
    })
    autoSwitch.setEnabled(settings.get('autoSwitch') === true)
    try {
      marksView = startSlotMarks({
        doc: document,
        win: window,
        getMarks: () => (roster ? slotMarksFor(result, teamPlan, roster, nameOf) : null),
        getScores: () =>
          ratings && roster && ratingsShown(settings)
            ? {
                players: roster.players,
                info: id => ratings.get(id),
                type: id => (championStyles ? championStyles.get(id) : undefined)
              }
            : null,
        getWrong: () => (roster ? wrongTeamPlayers(reminderSplit(result, teamPlan, roster), roster, nameOf) : null),
        getRoster: () => (roster && roster.seats ? { seats: roster.seats, nameOf: knownName } : null)
      })
    } catch (e) {
      console.warn('[lobby-buddy] slot marks start failed', e)
    }
    try {
      badges = startLobbyBadges({
        doc: document,
        win: window,
        getMembers: () => (ratingsShown(settings) ? badgeMembers : null),
        getInfo: id => (ratings ? ratings.get(id) : undefined),
        getType: id => (championStyles ? championStyles.get(id) : undefined),
        getName: id => (championNames ? championNames.get(id) : undefined),
        getTogether: puuid =>
          ratings && myPuuid ? togetherRecord(ratings.get(myPuuid), ratings.get(puuid), myPuuid, puuid) : null
      })
    } catch (e) {
      console.warn('[lobby-buddy] lobby badges start failed', e)
    }
    try {
      csRates = startChampSelectRates({
        doc: document,
        win: window,
        getData: () => (ratesFeed ? ratesFeed.get() : null),
        isOn: () => phase === 'ChampSelect' && csMode === 'mayhem',
        getName: id => (championNames ? championNames.get(id) : undefined),
        idOfAlias: alias => (championNames ? championNames.idOf(alias) : undefined)
      })
      ratesFeed = createRatesFeed({ fetchFn: fetchWithTimeout(15000), store: window.DataStore })
      refreshChampionRates()
    } catch (e) {
      console.warn('[lobby-buddy] champion rates start failed', e)
    }
    try {
      // The hover card of the badges and the custom lobby scores.
      startRatingCard({ doc: document, win: window })
    } catch (e) {
      console.warn('[lobby-buddy] rating card start failed', e)
    }
    settings.onChange((key, value) => {
      if (key === 'autoSwitch') autoSwitch.setEnabled(value === true)
      if (key === 'language') applyLanguage()
      if (key === 'showRatings') {
        // Turned back on: the banners' ratings were not loaded meanwhile.
        if (value !== false) badgeKey = null
        loadBadgeRatings()
        onRatingsChanged()
      }
    })
    try {
      actions = startActionButtons({ doc: document, win: window, onAction, reattach })
    } catch (e) {
      console.warn('[lobby-buddy] action buttons failed', e)
    }
    try {
      preview = startShufflePreview({
        doc: document,
        reattach,
        onConfirm: doConfirm,
        // The user dropped the candidate (x, Escape) or the row went away.
        onClose: () => {
          candidate = null
          render()
        }
      })
    } catch (e) {
      console.warn('[lobby-buddy] preview failed', e)
    }
    try {
      searchPopup = startPlayerSearch({
        doc: document,
        reattach,
        onSearch: text => onSearch(text).catch(e => console.warn('[lobby-buddy] player search failed', e)),
        onInvite: doInvite,
        onOpen: openSearch,
        // Only ARAM Mayhem lobbies get the inline box, like the badges.
        inlineAllowed: () => badgeMembers !== null,
        onClose: () => {}
      })
    } catch (e) {
      console.warn('[lobby-buddy] player search start failed', e)
    }
    try {
      startSettingsButton({
        settings,
        doc: document,
        win: window,
        version: VERSION,
        getUpdate: () => updateInfo,
        getDownloaded: () => downloaded,
        onReload: reloadForUpdate,
        // The actions sit right next to the gear and follow it.
        onPlace: spot => {
          if (actions) actions.place(spot)
          if (preview) preview.place(spot)
          if (searchPopup) searchPopup.place(spot)
        }
      })
    } catch (e) {
      console.warn('[lobby-buddy] settings button failed', e)
    }
    if (pluginSocket) {
      try {
        startTools({ socket: pluginSocket, settings, fetchFn: fetchWithTimeout(15000), doc: document })
      } catch (e) {
        console.warn('[lobby-buddy] tools failed', e)
      }
    }
    try {
      startDragGuard({
        doc: document,
        win: window,
        selector: `#${ACTIONS_ID}, #${PREVIEW_ID}, #${SEARCH_ID}, #${SEARCH_INLINE_ID}, #${BUTTON_ID}, #${POPOVER_ID}`
      })
    } catch (e) {
      console.warn('[lobby-buddy] drag guard failed', e)
    }
    try {
      startLegacyGuard({ doc: document, win: window, onOldCopy: () => toastWarning(t('toastOldCopy')) })
    } catch (e) {
      console.warn('[lobby-buddy] old copy guard failed', e)
    }
    render()
  } catch (e) {
    console.warn('[lobby-buddy] load failed', e)
    return
  }
  fetchInitialPhase()
  fetchInitialLobby()
  loadClientLanguage()
  startUpdateCheck()
  startDiskCheck()
}
