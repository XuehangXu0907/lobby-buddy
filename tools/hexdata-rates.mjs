// Reads Hexdata's ARAM Mayhem hero table (https://hexdata.com.cn/heroes) and
// writes each champion's win rate and pick rate as JSON, with Hexdata's
// credit, patch, data date and build id. The daily GitHub Action
// (.github/workflows/hexdata-rates.yml) publishes it on the data branch, where
// Lobby Buddy reads it once a day (champ-select-rates.js).
//
// Usage: node tools/hexdata-rates.mjs <out.json>
import { writeFileSync, renameSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const SOURCE_URL = 'https://hexdata.com.cn/heroes'
export const CREDIT = '数据来源：Hexdata（hexdata.com.cn）'
// Fewer heroes than this means the page changed: keep the old file.
export const MIN_CHAMPIONS = 150

const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

// { patch, date, buildId, champions: { [id]: { win, games } } } from the
// page's table: rows of <a href="/hero/<id>-<slug>">name</a> then
// "胜率 58.6% · 样本 9,866,110".
export function parseHeroes(html) {
  const page = String(html)
  const body = page.replace(/<script[\s\S]*?<\/script>/gi, ' ')
  const champions = {}
  for (const row of body.split(/(?=href="\/hero\/\d+-)/)) {
    const id = /^href="\/hero\/(\d+)-/.exec(row)
    const stats = /胜率\s*([\d.]+)%\s*·\s*样本\s*([\d,]+)/.exec(text(row))
    if (!id || !stats || champions[id[1]]) continue
    champions[id[1]] = { win: Number(stats[1]), games: Number(stats[2].replace(/,/g, '')) }
  }
  const patch = /Patch\s*([\d.]+)/.exec(page)
  const date = /数据日期\s*(\d{4}-\d{2}-\d{2})/.exec(text(page))
  const build = /hexdata-\d{4}-\d{2}-\d{2}-[0-9a-f]+/.exec(page)
  return { patch: patch ? patch[1] : '', date: date ? date[1] : '', buildId: build ? build[0] : '', champions }
}

// The published data: win rate as given, pick rate as the share of games the
// champion was in (each game has ten champions), both in percent with one
// decimal. Sample sizes stay out: only the two rates are needed.
export function ratesData({ patch, date, buildId, champions }) {
  const games = Object.values(champions).reduce((sum, c) => sum + c.games, 0) / 10
  const rates = {}
  for (const [id, c] of Object.entries(champions)) {
    rates[id] = { win: c.win, pick: games > 0 ? Math.round((1000 * c.games) / games) / 10 : 0 }
  }
  return {
    source: 'Hexdata',
    credit: CREDIT,
    url: SOURCE_URL,
    patch,
    date,
    buildId,
    note: 'ARAM Mayhem win and pick rates from Hexdata\'s sampled games, not every game on the server.',
    champions: rates
  }
}

// The JSON text: one line per field and per champion, so a day's diff shows what moved.
export function formatData(data) {
  const { champions, ...head } = data
  const lines = Object.entries(head).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`)
  const rows = Object.entries(champions).map(([id, c]) => `    ${JSON.stringify(id)}: ${JSON.stringify(c)}`)
  return `{\n${lines.join('\n')}\n  "champions": {\n${rows.join(',\n')}\n  }\n}\n`
}

async function main() {
  const out = process.argv[2]
  if (!out) throw new Error('usage: node tools/hexdata-rates.mjs <out.json>')
  const res = await fetch(SOURCE_URL, { headers: { 'User-Agent': 'lobby-buddy-rates (+https://github.com/XuehangXu0907/lobby-buddy)' } })
  if (!res.ok) throw new Error(`Hexdata answered ${res.status}`)
  const parsed = parseHeroes(await res.text())
  const count = Object.keys(parsed.champions).length
  if (count < MIN_CHAMPIONS) throw new Error(`only ${count} champions found; the page may have changed`)
  const tmp = out + '.tmp'
  writeFileSync(tmp, formatData(ratesData(parsed)), 'utf8')
  renameSync(tmp, out)
  console.log(`${count} champions, patch ${parsed.patch}, data ${parsed.date}, build ${parsed.buildId} -> ${out}`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(e => {
    console.error('hexdata-rates failed:', e.message)
    process.exit(1)
  })
}
