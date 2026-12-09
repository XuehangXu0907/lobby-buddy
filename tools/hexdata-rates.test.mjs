import test from 'node:test'
import assert from 'node:assert/strict'
import { parseHeroes, ratesData, formatData } from './hexdata-rates.mjs'

const page = `<html><title>海克斯大乱斗英雄胜率排行 · Patch 16.23 - Hexdata</title>
<script>{"x":"href=\\"/hero/1-annie\\" 胜率 99.9% · 样本 1"}</script>
<meta name="build" content="hexdata-2026-12-07-3cc7e031c878">
<p>数据日期 2026-12-07，覆盖 173 位英雄</p>
<table><tbody>
<tr><td><a href="/hero/157-yasuo">疾风剑豪（亚索）</a></td><td>胜率 58.6% · 样本 9,866,110</td><td><a href="/hero/157-yasuo">查看详情</a></td></tr>
<tr><td><a href="/hero/4-twistedfate">卡牌大师（崔斯特）</a></td><td>胜率 57.0% · 样本 10,133,890</td><td><a href="/hero/4-twistedfate">查看详情</a></td></tr>
</tbody></table></html>`

test('parseHeroes: id, win rate and games per hero, patch, data date and build; scripts ignored', () => {
  assert.deepEqual(parseHeroes(page), {
    patch: '16.23',
    date: '2026-12-07',
    buildId: 'hexdata-2026-12-07-3cc7e031c878',
    champions: { 157: { win: 58.6, games: 9866110 }, 4: { win: 57, games: 10133890 } }
  })
  assert.deepEqual(parseHeroes('<html>nothing</html>'), { patch: '', date: '', buildId: '', champions: {} })
})

test('ratesData: win and pick rate only (ten champions per game), with the credit and the snapshot', () => {
  const data = ratesData(parseHeroes(page))
  // 20,000,000 champion games = 2,000,000 games.
  assert.deepEqual(data.champions, { 157: { win: 58.6, pick: 493.3 }, 4: { win: 57, pick: 506.7 } })
  assert.equal(data.credit, '数据来源：Hexdata（hexdata.com.cn）')
  assert.deepEqual([data.source, data.url, data.patch, data.date, data.buildId], [
    'Hexdata',
    'https://hexdata.com.cn/heroes',
    '16.23',
    '2026-12-07',
    'hexdata-2026-12-07-3cc7e031c878'
  ])
  assert.match(data.note, /sampled/)
})

test('formatData: valid JSON, one line per champion', () => {
  const data = ratesData(parseHeroes(page))
  const text = formatData(data)
  assert.deepEqual(JSON.parse(text), data)
  assert.match(text, /\n    "157": \{"win":58\.6,"pick":493\.3\}\n  \}\n\}\n$/)
  assert.match(text, /\n    "4": \{"win":57,"pick":506\.7\},\n/)
})
