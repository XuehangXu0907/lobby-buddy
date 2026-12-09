// Moves the local player to the side a team line in the lobby chat puts them on.
// Pure helpers plus a factory for the client glue; nothing here touches
// window, document or fetch at import time.

import { postStart } from './shuffle-lock.js'
import { verifyLine } from './post-code.js'

export const ATTEMPT_GAP_MS = 1500

// Team lines in every language the plugin posts, whatever the reader's language:
// 【一队】1. a 2. b  【一隊】1. a 2. b  [Team 1] 1. a 2. b  [1팀] 1. a 2. b
// and the older forms 【一队 均分53】a、b  [Team 1 avg 53] a、b  【队伍1 平均53】
// 【蓝队】 【藍隊】 [Blue]. Team 1 (blue) is custom team 100.
const TEAM_LINE =
  /^(?:【(一[队隊]|二[队隊]|蓝队|红队|藍隊|紅隊|[队隊]伍 ?[12])(?: ?(?:平均|均分)\d+)?】|\[(Blue|Red|Team [12]|[12]팀)(?: avg \d+)?\])(.*)$/
const BLUE_LABEL = /^(?:一[队隊]|蓝队|藍隊|Blue|[队隊]伍 ?1|Team 1|1팀)$/
const CHAT_PATH = '/lol-chat/v1/conversations'
const SUMMONER_PATH = '/lol-summoner/v1/current-summoner'
const MOVE_PATH = '/lol-lobby/v2/lobby/team/'
const DEFAULT_SPECTATOR_SEATS = 4

// The names after the label: numbered "1. a 2. b" (cut at " 2. ", " 3. " and so
// on, in turn, so a name with digits or spaces stays whole), or joined by 、 as
// older versions posted them.
function splitNames(text) {
  const body = text.trim()
  if (!/^1\.\s/.test(body)) return body.split('、').map(n => n.trim()).filter(Boolean)
  const names = []
  let rest = body.replace(/^1\.\s+/, '')
  for (let k = 2; ; k++) {
    const cut = new RegExp(String.raw`\s${k}\.\s+`).exec(rest)
    if (!cut) {
      names.push(rest.trim())
      break
    }
    names.push(rest.slice(0, cut.index).trim())
    rest = rest.slice(cut.index + cut[0].length)
  }
  return names.filter(Boolean)
}

export function parseTeamLine(body) {
  const match = TEAM_LINE.exec(String(body == null ? '' : body).trim())
  if (!match) return null
  return { team: BLUE_LABEL.test(match[1] || match[2]) ? 'blue' : 'red', names: splitNames(match[3]) }
}

// The team post a chat message is, or null: its code must verify against the
// message's own sender (set by the chat server) and this lobby's partyId, and
// its text must be a team line of the side the code was made for.
// Returns { line, sender, nonce } for a post.
export function teamPostOf(message, partyId) {
  const checked = verifyLine({
    body: message && message.body,
    fromPuuid: message && message.fromPuuid,
    partyId
  })
  if (!checked.ok) return null
  const line = parseTeamLine(checked.text)
  if (!line || line.team !== (checked.team === 1 ? 'blue' : 'red')) return null
  return { line, sender: message.fromPuuid, nonce: checked.nonce }
}

// The plan the newest verified team post in the chat describes, as
// { team1: [names], team2: [names] } (team 100 and 200), or null without any
// verified post. The other side counts when the same sender posted it in the
// same send (same nonce). The names are as posted: short, or with #tag when ambiguous.
export function planFrom(messages, partyId) {
  const found = newestPlan(messages, partyId)
  return found ? found.plan : null
}

// planFrom's plan with the puuid of the player who posted it: { plan, sender } or null.
function newestPlan(messages, partyId) {
  const posts = []
  let order = 0
  for (const message of messages || []) {
    const time = Date.parse(message && message.timestamp)
    const post = Number.isFinite(time) ? teamPostOf(message, partyId) : null
    if (post) posts.push({ ...post, time, order: order++ })
  }
  if (!posts.length) return null
  posts.sort((a, b) => a.time - b.time || a.order - b.order)
  const newest = posts[posts.length - 1]
  const plan = { team1: [], team2: [] }
  const key = team => (team === 'blue' ? 'team1' : 'team2')
  plan[key(newest.line.team)] = newest.line.names
  for (let i = posts.length - 2; i >= 0; i--) {
    const other = posts[i]
    if (other.sender !== newest.sender || other.nonce !== newest.nonce || other.line.team === newest.line.team) continue
    plan[key(other.line.team)] = other.line.names
    break
  }
  return { plan, sender: newest.sender }
}

// The newest team-looking line in the chat when it does not carry a valid code, else null.
export function newestIgnoredLine(messages, partyId) {
  let newest = null
  let order = 0
  for (const message of messages || []) {
    const time = Date.parse(message && message.timestamp)
    if (!Number.isFinite(time) || !parseTeamLine(message && message.body)) continue
    order += 1
    if (!newest || time > newest.time || (time === newest.time && order > newest.order)) newest = { message, time, order }
  }
  return newest !== null && teamPostOf(newest.message, partyId) === null ? newest.message : null
}

// True when the newest team-looking line in the chat does not carry a valid code.
export function newestTeamLineIgnored(messages, partyId) {
  return newestIgnoredLine(messages, partyId) !== null
}

// A stable key of a chat message: its id, else its time and text.
function messageKey(message) {
  return message.id != null ? `id:${message.id}` : `${message.timestamp}|${message.body}`
}

// The latest verified team post (newer than `since`, in ms) that names me, as
// { team, at } with the post's time, or null.
export function latestAssignment(messages, myLabels, since, partyId) {
  const timed = []
  for (const message of messages || []) {
    const time = Date.parse(message && message.timestamp)
    if (Number.isFinite(time) && time > since) timed.push({ message, time })
  }
  timed.sort((a, b) => a.time - b.time)
  let found = null
  for (const { message, time } of timed) {
    const post = teamPostOf(message, partyId)
    if (post && post.line.names.some(name => myLabels.includes(name))) found = { team: post.line.team, at: time }
  }
  return found
}

// The side of the latest verified team post (newer than `since`, in ms) that names me.
export function assignmentFrom(messages, myLabels, since, partyId) {
  const found = latestAssignment(messages, myLabels, since, partyId)
  return found ? found.team : null
}

export function nextMove({ spot, target, counts, teamSize, spectatorSeats }) {
  if (spot === target) return null
  if (counts[target] < teamSize) return target === 'blue' ? 'TEAM1' : 'TEAM2'
  if (spot !== 'spectator' && counts.spectators < spectatorSeats) return 'SPECTATOR'
  return 'wait'
}

export function shouldAttempt(lastAttemptAt, now) {
  return lastAttemptAt === null || lastAttemptAt === undefined || now - lastAttemptAt >= ATTEMPT_GAP_MS
}

function spotOf(roster, puuid) {
  const player = roster.players.find(p => p.puuid === puuid)
  if (player) return player.team
  if (roster.spectators.some(p => p.puuid === puuid)) return 'spectator'
  return null
}

// A lobby whose spectator policy is NotAllowed has no spectator seats at all.
function spectatorSeatsOf(lobby) {
  const config = (lobby && lobby.gameConfig) || {}
  if (config.spectatorPolicy === 'NotAllowed') return 0
  const seats = config.maxLobbySpectatorCount
  return Number.isFinite(seats) ? seats : DEFAULT_SPECTATOR_SEATS
}

function decodedUri(text) {
  try {
    return decodeURIComponent(text)
  } catch (e) {
    return text
  }
}

// The conversation id contains '@', which an event uri may carry percent-encoded.
function isConversationMessageUri(uri, id) {
  if (uri.startsWith(`${CHAT_PATH}/${id}/messages`)) return true
  return decodedUri(uri).startsWith(`${CHAT_PATH}/${decodedUri(String(id))}/messages`)
}

// fetchFn: fetch-like; now: () => ms; onStatus(status) is called when the
// status changes (null | 'moved-blue' | 'moved-red' | 'waiting' | 'failed').
// setTimer/clearTimer schedule the retry of a move held back by the gap.
export function createAutoSwitch({
  fetchFn,
  now = Date.now,
  onStatus = () => {},
  onPlan = () => {},
  onTeamPost = () => {},
  onIgnored = () => {},
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = id => clearTimeout(id)
}) {
  let enabled = false
  let enabledAt = 0
  let roster = null
  let lobby = null
  let enteredAt = 0
  let target = null
  // Time of the newest team line that set a target; older lines never re-arm it.
  let armedAt = 0
  let status = null
  let moved = false
  let lastAttemptAt = null
  let retryTimer = null
  let busy = false
  let dirty = false
  let generation = 0
  let refreshSeq = 0
  let conversationId = null
  let me = null
  let planText = 'null'
  let ignored = false
  let ignoredKey = null
  // Messages already counted for the shuffle lock, and whether the chat was read yet.
  let seenPosts = new Set()
  let chatRead = false

  // Reports the start time of every team post not seen before. The first read of a
  // lobby's chat is history (see postStart); later ones arrived while we watched.
  function reportPosts(list, partyId) {
    const firstSeen = now()
    const live = chatRead
    chatRead = true
    for (const message of list) {
      if (!teamPostOf(message, partyId)) continue
      const key = messageKey(message)
      if (seenPosts.has(key)) continue
      seenPosts.add(key)
      try {
        onTeamPost(postStart({ firstSeen, timestamp: Date.parse(message.timestamp), live }))
      } catch (e) {
        console.warn('[lobby-buddy] team post failed', e)
      }
    }
  }

  // Reports the plan read from the chat (with the lobby's key and the puuid of
  // the player who posted it), or null.
  function setPlan(plan, sender = null) {
    const next = plan && roster ? { lobbyKey: roster.lobbyKey, team1: plan.team1, team2: plan.team2, sender } : null
    const text = JSON.stringify(next)
    if (text === planText) return
    planText = text
    try {
      onPlan(next)
    } catch (e) {
      console.warn('[lobby-buddy] auto switch plan failed', e)
    }
  }

  // Reports whether the newest team-looking line was ignored for its code, with
  // that message's key; a newer ignored line reports again.
  function setIgnored(value, key = null) {
    if (value === ignored && key === ignoredKey) return
    ignored = value
    ignoredKey = key
    try {
      onIgnored(ignored, ignoredKey)
    } catch (e) {
      console.warn('[lobby-buddy] auto switch notice failed', e)
    }
  }

  function setStatus(value) {
    if (value === status) return
    status = value
    try {
      onStatus(status)
    } catch (e) {
      console.warn('[lobby-buddy] auto switch status failed', e)
    }
  }

  function cancelRetry() {
    if (retryTimer === null) return
    try {
      clearTimer(retryTimer)
    } catch (e) {
      console.warn('[lobby-buddy] auto switch retry cancel failed', e)
    }
    retryTimer = null
  }

  // One deferred attempt for a move the gap held back, so a seat that opens
  // just after our last move is still taken without another lobby update.
  function scheduleRetry(delay) {
    if (retryTimer !== null) return
    const g = generation
    try {
      retryTimer = setTimer(() => {
        retryTimer = null
        // The returned promise never rejects; tests await it.
        if (g === generation) return attempt().catch(e => console.warn('[lobby-buddy] auto switch retry failed', e))
        return null
      }, Math.max(0, delay))
    } catch (e) {
      retryTimer = null
      console.warn('[lobby-buddy] auto switch retry failed', e)
    }
  }

  function resetTarget() {
    cancelRetry()
    target = null
    armedAt = 0
    moved = false
    lastAttemptAt = null
    setStatus(null)
  }

  async function currentSummoner() {
    if (me) return me
    const res = await fetchFn(SUMMONER_PATH)
    if (!res.ok) return null
    const data = await res.json()
    if (data && data.puuid) me = data
    return me
  }

  async function lobbyConversationId(g) {
    if (conversationId) return conversationId
    const res = await fetchFn(CHAT_PATH)
    const list = res.ok ? await res.json() : []
    if (g !== generation) return null
    const found = (Array.isArray(list) ? list : []).find(c => c.type === 'customGame')
    conversationId = found ? found.id : null
    return conversationId
  }

  function countsOf() {
    const bots = roster.bots || {}
    return {
      blue: roster.players.filter(p => p.team === 'blue').length + (bots.blue || 0),
      red: roster.players.filter(p => p.team === 'red').length + (bots.red || 0),
      spectators: roster.spectators.length
    }
  }

  async function attempt() {
    if (!enabled || !roster || !target) return
    if (busy) {
      dirty = true
      return
    }
    const g = generation
    const summoner = await currentSummoner()
    if (g !== generation || !summoner) return
    if (busy) {
      dirty = true
      return
    }
    const spot = spotOf(roster, summoner.puuid)
    if (!spot) return
    const move = nextMove({
      spot,
      target,
      counts: countsOf(),
      teamSize: roster.teamSize,
      spectatorSeats: spectatorSeatsOf(lobby)
    })
    if (move === null) {
      if (moved) setStatus(`moved-${target}`)
      else if (status === 'failed' || status === 'waiting') setStatus(null)
      // Arrived: let go of the target so the player's own later moves are not
      // fought. The note stays; a newly posted line arms the switch again.
      target = null
      moved = false
      cancelRetry()
      return
    }
    if (move === 'wait') {
      setStatus('waiting')
      return
    }
    const at = now()
    if (!shouldAttempt(lastAttemptAt, at)) {
      scheduleRetry(lastAttemptAt + ATTEMPT_GAP_MS - at)
      return
    }
    cancelRetry()
    lastAttemptAt = at
    busy = true
    const side = target
    try {
      const res = await fetchFn(MOVE_PATH + move, { method: 'POST' })
      if (g !== generation) return
      if (res.ok) {
        moved = true
        setStatus(move === 'SPECTATOR' ? 'waiting' : `moved-${side}`)
        return
      }
      let text = ''
      try {
        text = typeof res.text === 'function' ? await res.text() : ''
      } catch (e) {
        text = ''
      }
      if (g !== generation) return
      setStatus(res.status === 400 && text.includes('TEAM_SIZE_LIMIT') ? 'waiting' : 'failed')
    } catch (e) {
      console.warn('[lobby-buddy] auto switch move failed', e)
      if (g === generation) setStatus('failed')
    } finally {
      busy = false
      if (dirty) {
        dirty = false
        if (g === generation) await attempt()
      }
    }
  }

  async function refreshAssignment(id, g) {
    const seq = ++refreshSeq
    const [summoner, res] = await Promise.all([currentSummoner(), fetchFn(`${CHAT_PATH}/${id}/messages`)])
    if (!res.ok) return
    const messages = await res.json()
    // Apply only the newest read, and only if nothing was reset meanwhile.
    if (g !== generation || seq !== refreshSeq) return
    const list = Array.isArray(messages) ? messages : []
    const partyId = roster ? roster.lobbyKey : null
    reportPosts(list, partyId)
    const ignoredLine = newestIgnoredLine(list, partyId)
    setIgnored(ignoredLine !== null, ignoredLine ? messageKey(ignoredLine) : null)
    if (!summoner) return
    // The plan is read whatever the auto switch setting is.
    const newest = newestPlan(list, partyId)
    setPlan(newest ? newest.plan : null, newest ? newest.sender : null)
    if (!enabled) return
    const labels = [summoner.gameName, summoner.tagLine ? `${summoner.gameName}#${summoner.tagLine}` : null].filter(Boolean)
    const since = Math.max(enabledAt, enteredAt, armedAt)
    const found = latestAssignment(list, labels, since, partyId)
    if (!found) return
    armedAt = found.at
    if (found.team === target) return
    target = found.team
    moved = false
    lastAttemptAt = null
    cancelRetry()
    setStatus(null)
  }

  return {
    status: () => status,
    setEnabled(value) {
      const on = Boolean(value)
      if (on === enabled) return
      enabled = on
      generation += 1
      resetTarget()
      if (on) enabledAt = now()
    },
    // roster: readRoster(lobby) or null when not in a custom lobby.
    async onLobby(newRoster, newLobby) {
      try {
        const changed = !newRoster || !roster || newRoster.lobbyKey !== roster.lobbyKey
        roster = newRoster
        lobby = newLobby
        if (changed) {
          generation += 1
          conversationId = null
          seenPosts = new Set()
          chatRead = false
          resetTarget()
          setPlan(null)
          setIgnored(false)
          if (newRoster) enteredAt = now()
        }
        await attempt()
      } catch (e) {
        console.warn('[lobby-buddy] auto switch lobby failed', e)
      }
    },
    // Reads the lobby chat once now: a lobby joined later already holds team lines.
    async readPlan() {
      try {
        if (!roster) return
        const g = generation
        const id = await lobbyConversationId(g)
        if (g !== generation || !id) return
        await refreshAssignment(id, g)
        if (g === generation) await attempt()
      } catch (e) {
        console.warn('[lobby-buddy] auto switch plan read failed', e)
      }
    },
    async onChatEvent(event) {
      try {
        const uri = event && event.uri
        if (!roster || typeof uri !== 'string') return
        if (!uri.startsWith(CHAT_PATH + '/') || !uri.includes('/messages')) return
        const g = generation
        const id = await lobbyConversationId(g)
        if (g !== generation || !id || !isConversationMessageUri(uri, id)) return
        await refreshAssignment(id, g)
        if (g === generation) await attempt()
      } catch (e) {
        console.warn('[lobby-buddy] auto switch chat failed', e)
      }
    }
  }
}
