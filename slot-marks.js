// Marks the empty seats of the client's custom lobby with the name of the
// player the latest team plan in the lobby chat puts there. slotMarks is pure;
// startSlotMarks is the DOM glue and touches nothing at import time.

import { reattach } from './index.js'
import { badgeView } from './lobby-badges.js'
import { playerMeta } from './champion-style.js'
import { t } from './i18n.js'
import { watchDom } from './dom-watch.js'
import { teamAverageOf } from './balance.js'

export const MARK_CLASS = 'rs-slot-mark'
export const MARK_STYLE_ID = 'room-shuffle-marks-style'
export const MARK_POLL_MS = 500
export const SCORE_CLASS = 'rs-row-score'
export const WRONG_CLASS = 'rs-wrong-team'
export const AVG_CLASS = 'rs-team-avg'
export const META_CLASS = 'rs-row-meta'

const SCORE_STYLE = 'margin-left:12px;font-size:12px;font-weight:700;white-space:nowrap;flex:none;pointer-events:auto'
const WRONG_STYLE =
  'margin-left:10px;padding:0 4px;font-size:11px;font-weight:700;line-height:16px;color:#e84057;' +
  'border:1px solid rgba(232,64,87,.55);border-radius:2px;white-space:nowrap;flex:none;pointer-events:auto'
const META_STYLE =
  'margin-left:8px;font-size:11px;font-weight:600;color:#a09b8c;white-space:nowrap;flex:none;pointer-events:auto'
const META_VALUE_COLOR = '#cdbe91'
const META_SEP_STYLE = 'margin:0 5px;color:#785a28'
const AVG_STYLE = 'margin-left:12px;font-weight:700;white-space:nowrap;pointer-events:auto'
const AVG_LABEL_STYLE = 'margin-right:4px;font-size:11px;font-weight:400;color:#5b5a56'
const TONE_COLORS = { high: '#0ac8b9', mid: '#c8aa6e', low: '#e84057' }
const DIM_COLOR = '#a09b8c'

const MARK_CSS =
  '.rs-slot-mark{margin-left:12px;color:#c8aa6e;font-size:13px;opacity:.9;white-space:nowrap;' +
  'overflow:hidden;text-overflow:ellipsis;pointer-events:none}' +
  // The score and tag take room the client did not plan for: keep the name on
  // one line (cut with an ellipsis past 150 px, so score, KDA and tag stay clear
  // of the rank column) and let the row's left half spill into the empty middle of the row.
  '.custom-lobby-show li.custom-game-team-member .custom-member-info-left{overflow:visible}' +
  '.custom-lobby-show li.custom-game-team-member .custom-member-name{white-space:nowrap;flex:none;' +
  'max-width:150px;overflow:hidden;text-overflow:ellipsis}'

const LOBBY = '.custom-root.custom-lobby-show'
const COLUMNS = ['.custom-game-team-one', '.custom-game-team-two']
const ROW = 'li.custom-game-team-member'
const PLACEHOLDER = '.custom-team-member-placeholder'
const INFO = '.custom-member-info-left'
const NAME = '.custom-member-name'
const HEADER = '.team-header'

function shortName(name) {
  return String(name).split('#')[0]
}

// The planned names that should take a seat on each team and are not there yet:
// the player is in the lobby (seat or spectators) on another side. Names are
// matched like auto switch does, by the full name or the one without #tag.
// Returns { team1: [names], team2: [names] } in plan order.
export function slotMarks(plan, roster, nameOf) {
  const marks = { team1: [], team2: [] }
  if (!plan || !roster) return marks
  const members = [...roster.players, ...roster.spectators]
  const find = name =>
    members.find(m => {
      const full = String(nameOf(m.puuid))
      return full === name || shortName(full) === name
    })
  for (const [key, team] of [['team1', 'blue'], ['team2', 'red']]) {
    const seen = new Set()
    for (const name of plan[key] || []) {
      const member = find(name)
      if (!member || member.team === team || seen.has(member.puuid)) continue
      seen.add(member.puuid)
      marks[key].push(name)
    }
  }
  return marks
}

function removeAll(list) {
  for (const el of Array.from(list)) el.remove()
}

// Puts one mark per empty row of a column, in order, and takes marks off every
// other row. Touches the DOM only where the wanted text differs.
function markColumn(doc, column, names) {
  let emptyIndex = 0
  for (const row of Array.from(column.querySelectorAll(ROW))) {
    const placeholder = row.querySelector(PLACEHOLDER)
    const marks = Array.from(row.querySelectorAll('.' + MARK_CLASS))
    const info = placeholder ? row.querySelector(INFO) : null
    const wanted = info && emptyIndex < names.length ? `→ ${names[emptyIndex]}` : null
    if (placeholder) emptyIndex += 1
    if (wanted === null) {
      removeAll(marks)
      continue
    }
    if (marks.length === 1 && marks[0].textContent === wanted && marks[0].parentNode === info) continue
    removeAll(marks)
    const mark = doc.createElement('span')
    mark.className = MARK_CLASS
    mark.textContent = wanted
    info.appendChild(mark)
  }
}

const scoreSig = v => [v.text, v.tone || '', v.title, v.note].join('')

function writeScore(doc, score, view) {
  score.setAttribute('data-sig', scoreSig(view))
  score.setAttribute('title', view.title)
  while (score.firstChild) score.removeChild(score.firstChild)
  const main = doc.createElement('span')
  main.style.color = view.tone ? TONE_COLORS[view.tone] : DIM_COLOR
  if (!view.tone) main.style.fontWeight = '400'
  main.textContent = view.text
  score.appendChild(main)
  if (view.note) {
    const note = doc.createElement('span')
    note.style.color = DIM_COLOR
    note.style.fontWeight = '400'
    note.style.marginLeft = '4px'
    note.textContent = view.note
    score.appendChild(note)
  }
}

// Keeps exactly one score right after the name of every seated player whose
// row id (the summonerId) is in the roster; no other row keeps one. Rows are
// matched by id only, never by the displayed name. players is
// [{ puuid, summonerId }]; getInfo(puuid) is the ratings entry.
function scoreColumn(doc, column, players, getInfo) {
  for (const row of Array.from(column.querySelectorAll(ROW))) {
    const scores = Array.from(row.querySelectorAll('.' + SCORE_CLASS))
    const id = row.id === undefined || row.id === null ? '' : String(row.id)
    const player = id
      ? players.find(p => p.summonerId !== undefined && p.summonerId !== null && String(p.summonerId) === id)
      : null
    const info = row.querySelector(INFO)
    const name = info && !row.querySelector(PLACEHOLDER) ? info.querySelector(NAME) : null
    if (!player || !name) {
      removeAll(scores)
      continue
    }
    const view = badgeView(getInfo(player.puuid), { bare: true })
    if (
      scores.length === 1 &&
      scores[0].getAttribute('data-sig') === scoreSig(view) &&
      scores[0].parentNode === info &&
      name.nextSibling === scores[0]
    ) {
      continue
    }
    removeAll(scores)
    const score = doc.createElement('span')
    score.className = SCORE_CLASS
    score.setAttribute('style', SCORE_STYLE)
    writeScore(doc, score, view)
    info.insertBefore(score, name.nextSibling)
  }
}

const toneOf = rating => (rating >= 60 ? 'high' : rating >= 45 ? 'mid' : 'low')

// The rounded mean rating of the seated players of a column (rows matched by
// summonerId, like the row scores), by the same rule as the preview and the
// chat lines: null unless every one of them has a ready rating (a player with
// no games counts as the neutral rating), and null when none is seated.
export function columnAverage(column, players, getInfo) {
  const ids = []
  for (const row of Array.from(column.querySelectorAll(ROW))) {
    const id = row.id === undefined || row.id === null ? '' : String(row.id)
    if (!id || row.querySelector(PLACEHOLDER)) continue
    const player = players.find(p => p.summonerId !== undefined && p.summonerId !== null && String(p.summonerId) === id)
    if (player) ids.push(player.puuid)
  }
  return teamAverageOf(ids, getInfo)
}

// Keeps one "AVG n" span at the end of the column's header (TEAM 1 / TEAM 2),
// or none when the column has no ready rating.
function avgColumn(doc, column, players, getInfo) {
  const header = column.querySelector(HEADER)
  if (!header) return
  const spans = Array.from(header.querySelectorAll('.' + AVG_CLASS))
  const avg = columnAverage(column, players, getInfo)
  if (avg === null) {
    removeAll(spans)
    return
  }
  const label = t('teamAvg')
  const sig = [label, avg].join('')
  if (spans.length === 1 && spans[0].parentNode === header && spans[0].getAttribute('data-sig') === sig) return
  removeAll(spans)
  const span = doc.createElement('span')
  span.className = AVG_CLASS
  span.setAttribute('style', AVG_STYLE)
  span.setAttribute('data-sig', sig)
  const dim = doc.createElement('span')
  dim.setAttribute('style', AVG_LABEL_STYLE)
  dim.textContent = label
  const number = doc.createElement('span')
  number.style.color = TONE_COLORS[toneOf(avg)]
  number.style.fontSize = '14px'
  number.textContent = String(avg)
  span.appendChild(dim)
  span.appendChild(number)
  header.appendChild(span)
}

// Keeps one "KDA 3.4 · Frontline" span right after the score of every seated
// row whose player has a ready rating; the known parts only, none when neither
// is known. typeOf(championId) is the loaded attack type.
function metaColumn(doc, column, players, getInfo, typeOf) {
  for (const row of Array.from(column.querySelectorAll(ROW))) {
    const metas = Array.from(row.querySelectorAll('.' + META_CLASS))
    const id = row.id === undefined || row.id === null ? '' : String(row.id)
    const player = id
      ? players.find(p => p.summonerId !== undefined && p.summonerId !== null && String(p.summonerId) === id)
      : null
    const info = row.querySelector(INFO)
    const score = info && player && !row.querySelector(PLACEHOLDER) ? info.querySelector('.' + SCORE_CLASS) : null
    const meta = score && score.parentNode === info ? playerMeta(getInfo(player.puuid), typeOf) : null
    const parts = []
    if (meta && meta.kda !== null) parts.push({ label: t('kdaLabel'), value: meta.kda })
    if (meta && meta.styleText) parts.push({ label: '', value: meta.styleText })
    if (!parts.length) {
      removeAll(metas)
      continue
    }
    const sig = parts.map(p => p.label + '' + p.value).join('')
    if (metas.length === 1 && metas[0].parentNode === info && score.nextSibling === metas[0] && metas[0].getAttribute('data-sig') === sig) {
      continue
    }
    removeAll(metas)
    const span = doc.createElement('span')
    span.className = META_CLASS
    span.setAttribute('style', META_STYLE)
    span.setAttribute('data-sig', sig)
    parts.forEach((part, i) => {
      if (i > 0) {
        const sep = doc.createElement('span')
        sep.setAttribute('style', META_SEP_STYLE)
        sep.textContent = '·'
        span.appendChild(sep)
      }
      if (part.label) {
        const label = doc.createElement('span')
        label.textContent = part.label + ' '
        span.appendChild(label)
      }
      const value = doc.createElement('span')
      value.style.color = META_VALUE_COLOR
      value.textContent = part.value
      span.appendChild(value)
    })
    info.insertBefore(span, score.nextSibling)
  }
}

// Keeps exactly one "wrong team" tag right after the score (or the name when
// there is no score) of every seated row whose id (summonerId) is in wrong,
// [{ summonerId, team }]; no other row keeps one.
function wrongColumn(doc, column, wrong) {
  for (const row of Array.from(column.querySelectorAll(ROW))) {
    const tags = Array.from(row.querySelectorAll('.' + WRONG_CLASS))
    const id = row.id === undefined || row.id === null ? '' : String(row.id)
    const entry = id
      ? wrong.find(p => p.summonerId !== undefined && p.summonerId !== null && String(p.summonerId) === id)
      : null
    const info = row.querySelector(INFO)
    const name = info && !row.querySelector(PLACEHOLDER) ? info.querySelector(NAME) : null
    if (!entry || !name) {
      removeAll(tags)
      continue
    }
    const meta = info.querySelector('.' + META_CLASS)
    const score = info.querySelector('.' + SCORE_CLASS)
    const anchor = meta && meta.parentNode === info ? meta : score && score.parentNode === info ? score : name
    const text = t('wrongTeam')
    const title = t('wrongTeamTitle', { team: t(entry.team === 'blue' ? 'team1' : 'team2') })
    if (
      tags.length === 1 &&
      tags[0].parentNode === info &&
      anchor.nextSibling === tags[0] &&
      tags[0].textContent === text &&
      tags[0].getAttribute('title') === title
    ) {
      continue
    }
    removeAll(tags)
    const tag = doc.createElement('span')
    tag.className = WRONG_CLASS
    tag.setAttribute('style', WRONG_STYLE)
    tag.setAttribute('title', title)
    tag.textContent = text
    info.insertBefore(tag, anchor.nextSibling)
  }
}

// getMarks() returns { team1, team2 } or null (no plan). Ticks every
// MARK_POLL_MS because the client may re-render rows at any time.
// getScores() returns { players: [{ puuid, summonerId }], info(puuid), type(championId) }
// (type optional: the loaded attack type) or null
// (no ratings for this lobby); it is optional. getWrong() returns
// [{ summonerId, team }] of misplaced seated players or null; also optional.
export function startSlotMarks({ doc, win, getMarks, getScores, getWrong }) {
  let style = null
  const sweep = () => removeAll(doc.querySelectorAll('.' + MARK_CLASS))
  const sweepScores = () => removeAll(doc.querySelectorAll('.' + SCORE_CLASS))
  const sweepWrong = () => removeAll(doc.querySelectorAll('.' + WRONG_CLASS))
  const sweepMeta = () => removeAll(doc.querySelectorAll('.' + META_CLASS))
  const sweepAvg = () => removeAll(doc.querySelectorAll('.' + AVG_CLASS))
  const tick = () => {
    try {
      const head = doc.head || doc.body
      if (!style) {
        style = doc.createElement('style')
        style.id = MARK_STYLE_ID
        style.textContent = MARK_CSS
        head.appendChild(style)
      } else {
        reattach(style, head)
      }
      const lobby = doc.querySelector(LOBBY)
      const marks = lobby ? getMarks() : null
      const scores = lobby && getScores ? getScores() : null
      if (!marks) sweep()
      const wrong = lobby && getWrong ? getWrong() : null
      if (!scores) {
        sweepScores()
        sweepMeta()
        sweepAvg()
      }
      if (!wrong || !wrong.length) sweepWrong()
      if (!lobby || (!marks && !scores && !wrong)) return
      COLUMNS.forEach((selector, i) => {
        const column = lobby.querySelector(selector)
        if (!column) return
        if (marks) markColumn(doc, column, marks[i === 0 ? 'team1' : 'team2'] || [])
        if (scores) {
          scoreColumn(doc, column, scores.players || [], scores.info)
          avgColumn(doc, column, scores.players || [], scores.info)
          metaColumn(doc, column, scores.players || [], scores.info, scores.type)
        }
        if (wrong && wrong.length) wrongColumn(doc, column, wrong)
      })
    } catch (e) {
      console.warn('[room-shuffle] slot marks failed', e)
    }
  }
  const timer = win.setInterval(tick, MARK_POLL_MS)
  // Follow the client's re-renders at once; the poll stays as a fallback.
  const unwatch = watchDom(win, doc, tick)
  tick()
  return {
    tick,
    stop: () => {
      win.clearInterval(timer)
      unwatch()
      sweepAvg()
      sweepMeta()
    }
  }
}
