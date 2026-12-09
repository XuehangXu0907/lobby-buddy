// Reads Hexdata's ARAM Mayhem hero table (https://hexdata.com.cn/heroes) and
// writes winrates.local.js next to the plugin: each champion's win rate and
// pick rate, for this computer's own client only. Hexdata allows personal use
// with attribution; republishing the table needs their permission, so the
// file is git-ignored and never packaged.
//
// Usage: node tools/hexdata-rates.mjs [outFile]
import { writeFileSync, renameSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

export const SOURCE_URL = 'https://hexdata.com.cn/heroes'
// Fewer heroes than this means the page changed: keep the old file.
export const MIN_CHAMPIONS = 150

const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

// { patch, date, champions: { [id]: { win, games } } } from the page's table:
// rows of <a href="/hero/<id>-<slug>">name</a> then "胜率 58.6% · 样本 9,866,110".
export function parseHeroes(html) {
  const body = String(html).replace(/<script[\s\S]*?<\/script>/gi, ' ')
  const champions = {}
  const rows = body.split(/(?=href="\/hero\/\d+-)/)
  for (const row of rows) {
    const id = /^href="\/hero\/(\d+)-/.exec(row)
    const stats = /胜率\s*([\d.]+)%\s*·\s*样本\s*([\d,]+)/.exec(text(row))
    if (!id || !stats || champions[id[1]]) continue
    champions[id[1]] = { win: Number(stats[1]), games: Number(stats[2].replace(/,/g, '')) }
  }
  const patch = /Patch\s*([\d.]+)/.exec(html)
  const date = /数据日期\s*(\d{4}-\d{2}-\d{2})/.exec(text(html))
  return { patch: patch ? patch[1] : '', date: date ? date[1] : '', champions }
}

// The module text for winrates.local.js: win rate as given, pick rate as the
// share of games the champion was in (each game has ten champions).
export function ratesModule({ patch, date, champions }, fetchedAt) {
  const games = Object.values(champions).reduce((sum, c) => sum + c.games, 0) / 10
  const rates = {}
  for (const [id, c] of Object.entries(champions)) {
    rates[id] = { win: c.win, pick: games > 0 ? Math.round((1000 * c.games) / games) / 10 : 0 }
  }
  const data = { source: 'Hexdata', url: SOURCE_URL, patch, date, fetchedAt, champions: rates }
  return (
    '// Written by tools/hexdata-rates.mjs. Data source: Hexdata (hexdata.com.cn),\n' +
    '// for personal use on this computer only; do not commit or share.\n' +
    `export default ${JSON.stringify(data)}\n`
  )
}

async function main() {
  const out = process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), '..', 'winrates.local.js')
  const res = await fetch(SOURCE_URL, { headers: { 'User-Agent': 'lobby-buddy-rates' } })
  if (!res.ok) throw new Error(`Hexdata answered ${res.status}`)
  const parsed = parseHeroes(await res.text())
  const count = Object.keys(parsed.champions).length
  if (count < MIN_CHAMPIONS) throw new Error(`only ${count} champions found; the page may have changed`)
  const tmp = out + '.tmp'
  writeFileSync(tmp, ratesModule(parsed, new Date().toISOString()), 'utf8')
  renameSync(tmp, out)
  console.log(`${count} champions, patch ${parsed.patch}, data ${parsed.date} -> ${out}`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(e => {
    console.error('hexdata-rates failed:', e.message)
    process.exit(1)
  })
}
