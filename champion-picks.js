// The champion icons under each lobby banner: a player's most played champions
// and their best win rates over the same Mayhem games as the rating.
// championPicks and picksView are pure; createChampionNames reads the client's
// champion list once, through the fetchFn it is given.

import { t } from './i18n.js'
import { toneOf } from './rating-card.js'

export const PICK_COUNT = 3
// A champion played once is no habit, and one won game is no win rate.
export const MIN_MOST_GAMES = 2
export const MIN_RATE_GAMES = 3

export const iconPath = id => `/lol-game-data/assets/v1/champion-icons/${id}.png`
const SUMMARY_PATH = '/lol-game-data/assets/v1/champion-summary.json'

// stats is a rating's championStats ({ [id]: { games, wins, last } }).
// Returns { most, best }, each up to PICK_COUNT entries { id, games, wins, rate }
// (rate in whole percent). most: games, then wins, then the newest first;
// best: rate, then games, then the newest first. A champion may be in both.
export function championPicks(stats) {
  const entries = Object.entries(stats || {})
    .map(([id, s]) => ({
      id: Number(id),
      games: s && Number.isFinite(s.games) ? s.games : 0,
      wins: s && Number.isFinite(s.wins) ? s.wins : 0,
      last: s && Number.isFinite(s.last) ? s.last : Infinity
    }))
    .filter(e => Number.isFinite(e.id) && e.games > 0)
  const out = e => ({ id: e.id, games: e.games, wins: e.wins, rate: Math.round((e.wins / e.games) * 100) })
  const most = entries
    .filter(e => e.games >= MIN_MOST_GAMES)
    .sort((a, b) => b.games - a.games || b.wins - a.wins || a.last - b.last)
    .slice(0, PICK_COUNT)
    .map(out)
  const best = entries
    .filter(e => e.games >= MIN_RATE_GAMES)
    .sort((a, b) => b.wins / b.games - a.wins / a.games || b.games - a.games || a.last - b.last)
    .slice(0, PICK_COUNT)
    .map(out)
  return { most, best }
}

// The hover card of one icon (see rating-card.js renderCard):
// { kind: 'champion', title, sub, rows: [{ label, value, tone }] }.
export function pickCard(pick, name, gamesCount) {
  return {
    kind: 'champion',
    title: name || '',
    sub: Number.isFinite(gamesCount) ? t('cardGames', { n: gamesCount }) : '',
    rows: [
      { label: t('champGames'), value: String(pick.games), tone: null },
      { label: t('champRecord'), value: `${pick.wins} / ${pick.games - pick.wins}`, tone: null },
      { label: t('champRate'), value: `${pick.rate}%`, tone: toneOf(pick.rate) }
    ]
  }
}

// What the icon rows show for one ratings entry, or null when there is nothing:
// { rows: [{ key: 'most' | 'best', label, icons: [{ id, src, caption, tone, card }] }] }.
// nameOf(id) is the champion's name in the client's language, or undefined.
export function picksView(info, nameOf = () => undefined) {
  const rt = info && info.state === 'ready' ? info.rating : null
  if (!rt || rt.mark === 'none') return null
  const picks = championPicks(rt.championStats)
  const rows = []
  const icon = (pick, caption, tone) => ({
    id: pick.id,
    src: iconPath(pick.id),
    caption,
    tone,
    card: pickCard(pick, nameOf(pick.id), rt.count)
  })
  if (picks.most.length) {
    rows.push({ key: 'most', label: t('picksMost'), icons: picks.most.map(p => icon(p, t('picksGames', { n: p.games }), null)) })
  }
  if (picks.best.length) {
    rows.push({ key: 'best', label: t('picksBest'), icons: picks.best.map(p => icon(p, `${p.rate}%`, toneOf(p.rate))) })
  }
  return rows.length ? { rows } : null
}

// Champion names in the client's language, read once from its champion list,
// and each champion's id by its alias (case ignored; game asset paths use it).
// load() never rejects; a failed read is tried again on the next load().
export function createChampionNames({ fetchFn }) {
  const names = new Map()
  const aliases = new Map()
  let loading = null
  let loaded = false
  async function read() {
    try {
      const response = await fetchFn(SUMMARY_PATH)
      if (!response || !response.ok) throw new Error('status ' + (response && response.status))
      const list = await response.json()
      for (const c of Array.isArray(list) ? list : []) {
        if (c && Number.isFinite(c.id) && c.id > 0 && typeof c.name === 'string') names.set(c.id, c.name)
        if (c && Number.isFinite(c.id) && c.id > 0 && typeof c.alias === 'string') aliases.set(c.alias.toLowerCase(), c.id)
      }
      loaded = names.size > 0
    } catch (e) {
      console.warn('[lobby-buddy] champion names failed', e)
    }
    return loaded
  }
  function load() {
    if (loaded) return Promise.resolve(true)
    if (!loading) loading = read().finally(() => (loading = null))
    return loading
  }
  return { load, get: id => names.get(Number(id)), idOf: alias => aliases.get(String(alias).toLowerCase()) }
}
