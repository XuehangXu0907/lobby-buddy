# Lobby Buddy

Formerly room-shuffle. The installer removes the old room-shuffle folder.

English | [简体中文](README.zh-CN.md)

A [Pengu Loader](https://pengu.lol) plugin for League of Legends custom lobbies, made for ARAM Mayhem nights with friends.

- **Shuffle with a preview.** Splits the lobby into two teams balanced by a Mayhem rating, shows both teams in a box under the buttons, and posts them to the lobby chat only when you press **Confirm** in that box.
- **Fewer repeat teammates.** Shuffles avoid pairs who were on the same team in your last two custom games.
- **Signed team posts.** Every posted team line ends with a short code bound to the sender, the lobby and the names, so hand-typed or copied lines are ignored. After a valid post nobody can shuffle again for 20 seconds.
- **On the client's own lists.** Empty seats show who should sit there, players on the wrong team are tagged, and seated players show their rating, KDA and whether they mostly play frontline or ranged; each team header shows its average. **Remind** posts who still needs to move.
- **Find a player before inviting.** Paste a full Riot ID (Name#TAG) to see that player's rating, KDA and play style, then invite them; it works where the client's own invite search misses players. In custom lobbies it is the **Search & invite** button, in normal Mayhem lobbies a search box sits left of the gear.
- **Ratings in normal Mayhem lobbies** above each member's banner: rating, KDA and frontline or ranged in one line (on a friend's banner it ends with your record as teammates in matchmade games, e.g. `With you 6W 10L`), and under it their three most played champions and their three best win rates. Hovering the line or an icon opens a card with the breakdown. **Show ratings** in the settings hides all of these (the shuffle preview keeps them).
- **Champion win and pick rates in Mayhem champion select**: under each champion card to pick from, and the win rate on the bench and team portraits (hover for both rates, patch, data date and source). Data source: [resg.top](https://resg.top/). The [lobby-buddy-data](https://github.com/XuehangXu0907/lobby-buddy-data) repository mirrors resg.top's ARAM Mayhem statistics once a day and computes the rates from that mirror into its release. [Leagueforge](https://github.com/XuehangXu0907/lol-plugin-manager) downloads it into the plugin folder as `winrates.json`; the plugin reads only that file, so without Leagueforge (or with its automatic updates off) no rates show.
- Optional tools (off by default): auto switch to your team from the chat plan, auto accept, decline after accept, ARAM free bench swap.
- Text follows the client language (English, Simplified Chinese, Traditional Chinese, Korean); the language can also be chosen in the settings. Team posts in any of these languages are read by everyone.

## Install

1. Install [Pengu Loader](https://pengu.lol) 1.1 or newer.
2. Download the latest `lobby-buddy-v*.zip` from [Releases](https://github.com/XuehangXu0907/lobby-buddy/releases), unzip it and double-click `lobby-buddy\install-update.cmd`. It finds Pengu Loader and installs the newest release into its `plugins` folder.
   Or copy the `lobby-buddy` folder into `<Pengu Loader>\plugins` yourself.
3. Restart the League client.

With [Leagueforge](https://github.com/XuehangXu0907/lol-plugin-manager), updates are automatic: it installs new releases in the background after you sign in to Windows and every 6 hours. When a newer copy is on disk while the client is open, Lobby Buddy says so and its gear offers **Reload** (only at home or in a lobby, never in a queue, champ select or a game).

Without it, double-click `install-update.cmd` in `<Pengu Loader>\plugins\lobby-buddy`. The plugin checks this repository's `version.json` at most once a day and tells you when a newer release exists. Everyone in a lobby should use the same version.

## Rating

Each player's last 50 matchmade ARAM Mayhem games (custom games don't count: their teams are picked by hand; only games from the last two months), each item scored against their own team in that game (50 = team average, 100 = twice the average): kill participation 22%, damage to champions 18%, damage taken 15%, crowd control 15%, heals and shields on teammates 10%, win 10%, damage to structures 5%, minions 5%. Few champions are good at everything, so each game leaves out the player's lowest of damage, damage taken, crowd control and heals and shields, and its weight goes to the other three in proportion (without heals and shields: damage 21.75%, damage taken and crowd control 18.125% each). This lifts ratings by about 5, so a rating shows green from 65 and red under 50. Recent games weigh more (half weight every 20 games); fewer than 5 games pull the rating toward 50.

## Development

Plain ES modules, no build step. `node --test` runs the unit tests; `package.ps1` runs them and builds the release zip.

The team-post code is a forgery check against hand-typed lines, not a secret: anyone who reads this code can compute it for messages from their own account.

## License

MIT. Not endorsed by Riot Games. League of Legends is a trademark of Riot Games, Inc. Client plugins are used at your own risk.
