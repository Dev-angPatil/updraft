# Updraft

**Higher or lower? A two-button game on real pro esports stats, built for the Cloud9 booth.**

Pick VALORANT or League of Legends. You see a player or team and their number, then guess whether the next card's number is higher or lower. Every right answer lifts you higher into the sky. One wrong answer, or running out of time, ends the run.

- **Real tier-1 stats:** 2026 VCT (partner leagues, Masters, Champions) and LCK, LPL, LEC, LCS, MSI and Worlds. No tier-2 players, and no invented names or numbers.
- **Two buttons play the game:** pick a game, then Higher or Lower.
- **Rounds:** the stat changes every 3-5 right answers (random), with a full-screen "Round N" card, so a run might go kills per map → K/D at Masters → headshot % → kills at Champions.
- **Fair higher or lower:** each question flips a coin for the direction, so streaks like higher, higher, higher happen and the answers never just alternate.
- **Climbing difficulty:** every 5 right answers the two players sit closer together in the stat's ranking, the clock gets shorter, the sky changes (Clear, Golden, Dusk, Night, Orbit) and a "5 in a row!" burst of confetti plays. About 1 question in 5 is a surprise close call, even early on.
- **Result cards:** the run-over screen shows a QR code. Scanning it opens the player's card on their phone (gamer tag, streak, rank), ready to save as an image or share.
- **Cloud9 cards glow**, so the home team stands out.
- **Booth-ready:** a self-playing attract mode when nobody's playing, a daily top-10 board where players type their gamer tag, a prize line, and no repeat questions across recent runs.
- **Works offline:** after one visit with Wi-Fi, a service worker keeps the game and its data on the booth PC, so it survives a dropped network and even a reboot.

Category 3 (Event Mini Game) entry for the Cloud9 × JetBrains "Sky's The Limit" Hackathon 2026.

## Play

| | Left button | Right button |
|---|---|---|
| Title screen | VALORANT | League of Legends |
| Question | ▲ Higher | ▼ Lower |

After a top-10 run, type your gamer tag (up to 16 characters) and press Enter, or Esc to skip. A physical keyboard, a phone's on-screen keyboard and the mouse all work.

- **Keyboard:** ← ↑ A W for the left button, → ↓ D S for the right.
- **Touch:** tap the buttons, or swipe up and down during a question.
- **Mouse:** click.

## Run it

```bash
cd game
npm install
npm run dev        # http://localhost:5173
npm test           # dealer rules: no ties, no repeats, 3-5 answer rounds, stat changes each round, difficulty curve
npm run build      # static site in game/dist
npm run preview    # serve the build locally (http://localhost:4173), e.g. from a USB stick with no internet
```

The end-to-end check plays a full run in headless Chromium and saves screenshots. Start `npm run dev` first, then:

```bash
node tools/e2e.mjs e2e-shots 1600x900 12   # desktop
node tools/e2e.mjs e2e-shots 390x844 6      # phone
```

## Data

The game reads one file, `game/public/data/cards.json`. It never calls an API while running, so no API key reaches the browser and bad booth Wi-Fi can't break it.

```bash
python3 pipeline/public_data.py            # download (cached in pipeline/raw/) and build cards.json
python3 pipeline/public_data.py --offline  # rebuild from the cache only
python3 pipeline/validate.py               # what ships, and whether it is fit to ship
```

`public_data.py` works like this:
1. **League of Legends:** it asks Leaguepedia's Cargo API for every 2026 game of LCK, LPL, LEC and LCS, plus First Stand, MSI, Worlds and the Esports World Cup, one row per player per game.
2. **VALORANT:** it reads vlr.gg's stats table for each of the 15 tier-1 VCT 2026 events: every partner league's Kickoff, Stage 1 and Stage 2, both Masters, and Champions.
3. It loads everything into `pipeline/public.sqlite`, which you can open in DataGrip, and turns SQL aggregates into cards.

Requests are spaced out and cached, so each page is downloaded once. To refresh the numbers, delete `pipeline/raw/` and run it again.

Season levels need 20+ maps (VALORANT) or 20+ games (LoL). International levels need 4+. Most levels are per map or per game, so a player who simply played more matches doesn't win every question. Cloud9 players and teams get a "Cloud9" tag, and each round tends to open on one of them.

The raw downloads and the SQLite file are git-ignored. Only the aggregated `cards.json` ships.

| VALORANT levels | League of Legends levels |
|---|---|
| Kills, kills per map | Kills, kills per game |
| Assists per map, first kills per map | Assists per game, KDA |
| Best single map | Best single game |
| K/D, combat score, damage per round, headshot % | CS per minute, damage per minute, vision score |
| Clutches won | Different champions played |
| Kills and combat score at Champions | Kills and KDA at Worlds, kills at MSI |
| K/D and best map at Masters | Team win %, dragons per game, towers per game |

**GRID:** `pipeline/grid.py` and `pipeline/build_cards.py` build the same deck format from GRID's official data, if you have an API key:

```bash
GRID_API_KEY=... python3 pipeline/grid.py introspect   # check Series State fields
GRID_API_KEY=... python3 pipeline/build_cards.py --since 2026-01-01 --until 2026-12-31
```

## Booth setup

The full booth kit (parts list, offline setup, prize tips and a day-of checklist) is in [docs/BOOTH.md](docs/BOOTH.md).

- **Screen:** Chrome or Chromium in kiosk mode: `chromium --kiosk --app=https://<your-deploy-url>`.
- **Buttons:** two arcade buttons on a zero-delay USB encoder, mapped to ← and →. The encoder acts as a keyboard, so it needs no drivers.
- **Hidden operator keys:**
  - Ctrl+Shift+L clears today's leaderboard.
  - Ctrl+Shift+M toggles sound.
  - Ctrl+Shift+F toggles fullscreen.
- **`game/public/config.json`** tunes the event without code changes:
  - clock per difficulty step (`seconds`)
  - right answers per round, min and max (`roundLength`)
  - how close the two players get in the stat's ranking, per difficulty step (`gaps`, 0 = lowest, 1 = highest)
  - how often an early question is a surprise close call (`closeCallChance`)
  - where result-card QR codes point (`shareUrl`)
  - prize threshold (`prizeLine`)
  - idle reset (`idleSeconds`)
  - seconds of quiet on the title screen before the attract demo starts (`attractSeconds`, 0 = off)
  - how many past runs to avoid repeating (`recentRunsNoRepeat`)

## Project layout

```
game/                 Vite + TypeScript, no framework, no engine
  src/main.ts         screens, input, clock, reveal, round-change card, run-over and gamer tag
  src/dealer.ts       picks pairs: rounds, difficulty gaps, no ties, no repeats
  src/board.ts        daily leaderboard and recent-run memory (localStorage)
  src/share.ts        result cards: link, QR code and shareable PNG
  src/audio.ts        all sounds synthesised with Web Audio (no audio files), through a small reverb + compressor bus
  src/fx.ts           canvas particles: milestone confetti, answer sparks, miss shards
  src/style.css       the sky stages, drifting cloud layers, card motion and layouts for 16:9 and phones
  public/sw.js        offline cache for the booth
  tools/e2e.mjs       headless browser run-through
  tools/video/        records and cuts the demo video from the real game
pipeline/             Python standard library only
  public_data.py      Leaguepedia + vlr.gg → SQLite → cards.json (the shipped deck)
  grid.py             GRID GraphQL client with caching and retry
  build_cards.py      GRID → SQLite → cards.json
  deck_format.py      stat list and deck validation shared by all of the above
  sources.http        the data sources, to try in the JetBrains HTTP Client
docs/                 submission write-up, booth kit, video guide, AI workflow case study
.junie/guidelines.md  project rules for AI coding agents
```

## Built with

- **JetBrains Rider:** the game (TypeScript), the data pipeline (Python) and exploring `public.sqlite`.
- **Claude Code:** AI pair-programming.

How AI and JetBrains tools shaped the build: [docs/AI-WORKFLOW.md](docs/AI-WORKFLOW.md).

## Notes on data and IP

- League of Legends stats: [Leaguepedia](https://lol.fandom.com), licensed [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). VALORANT stats: [vlr.gg](https://www.vlr.gg). Both are credited on the result-card page.
- Cards show only player handles, team names and numbers.
- No agent or champion names or art, no Riot or event logos, and no player photos.
- Gamer tags go through a blocklist (`game/src/tagfilter.ts`) before they reach the leaderboard.

Updraft isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc. Updraft is not affiliated with Leaguepedia, vlr.gg or GRID.

## License

The code is MIT, see [LICENSE](LICENSE).

The stats in `game/public/data/cards.json` are not covered by the MIT licence. The League of Legends numbers are derived from Leaguepedia and stay under CC BY-SA 3.0. The VALORANT numbers come from vlr.gg.
