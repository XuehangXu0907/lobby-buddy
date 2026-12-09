import test from 'node:test'
import assert from 'node:assert/strict'
import { parseHeroes, ratesModule } from './hexdata-rates.mjs'

const page = `<html><title>海克斯大乱斗英雄胜率排行 · Patch 16.23 - Hexdata</title>
<script>{"x":"href=\\"/hero/1-annie\\" 胜率 99.9% · 样本 1"}</script>
<p>数据日期 2026-12-07，覆盖 173 位英雄</p>
<table><tbody>
<tr><td><a href="/hero/157-yasuo">疾风剑豪（亚索）</a></td><td>胜率 58.6% · 样本 9,866,110</td><td><a href="/hero/157-yasuo">查看详情</a></td></tr>
<tr><td><a href="/hero/4-twistedfate">卡牌大师（崔斯特）</a></td><td>胜率 57.0% · 样本 10,133,890</td><td><a href="/hero/4-twistedfate">查看详情</a></td></tr>
</tbody></table></html>`

test('parseHeroes: id, win rate and games per hero, patch and data date; scripts ignored', () => {
  assert.deepEqual(parseHeroes(page), {
    patch: '16.23',
    date: '2026-12-07',
    champions: { 157: { win: 58.6, games: 9866110 }, 4: { win: 57, games: 10133890 } }
  })
  assert.deepEqual(parseHeroes('<html>nothing</html>').champions, {})
})

test('ratesModule: pick rate is the share of games with ten champions per game, with the source', async () => {
  const code = ratesModule(parseHeroes(page), '2026-12-09T00:00:00.000Z')
  assert.match(code, /Hexdata \(hexdata\.com\.cn\)/)
  const data = (await import('data:text/javascript,' + encodeURIComponent(code))).default
  // 20,000,000 games of champions = 2,000,000 games.
  assert.deepEqual(data.champions, { 157: { win: 58.6, pick: 493.3 }, 4: { win: 57, pick: 506.7 } })
  assert.deepEqual([data.source, data.url, data.patch, data.date], ['Hexdata', 'https://hexdata.com.cn/heroes', '16.23', '2026-12-07'])
})
