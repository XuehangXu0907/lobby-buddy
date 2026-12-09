# Lobby Buddy champion rates

`winrates.json` holds each champion's ARAM Mayhem win rate and pick rate, in
percent. Lobby Buddy reads it in champion select.

数据来源：Hexdata（hexdata.com.cn）· https://hexdata.com.cn/heroes

The statistics are Hexdata's. The file names their patch, data date and build
id. The rates come from Hexdata's sampled ARAM Mayhem games, not every game on
the server; the pick rate is the share of games a champion was in. Hexdata is
an independent site, not affiliated with this project or with Riot Games.

The GitHub Action `.github/workflows/hexdata-rates.yml` on `main` updates the
file once a day.
