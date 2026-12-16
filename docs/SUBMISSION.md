# Updraft: submission write-up

**Category 3: Event Mini Game** · Cloud9 × JetBrains "Sky's The Limit" Hackathon 2026

- **Play:** https://updraft-navy.vercel.app
- **Code:** https://github.com/Dev-angPatil/updraft
- **Tagline:** Higher or lower? A two-button booth game on real tier-1 VALORANT and League of Legends stats.

![Title screen](screenshots/1-title.png)

---

## Inspiration

Esports booths need something a passer-by can understand in three seconds and finish in thirty. "Higher or lower" is that kind of game: no tutorial, two choices, one more go. Pro stats make it a fan game. Even people who know the scene get surprised ("Derke had how many kills at Champions?"), and newcomers learn who the big names are while they play. The hackathon is called "Sky's The Limit", so every right answer lifts you higher into the sky.

## Methodology: how Updraft solves the booth problem

A booth game has four jobs: pull people in, teach itself in seconds, finish fast so the line keeps moving,
and leave people with something to remember the brand by. We designed for each one:

| Booth problem | Our approach |
|---|---|
| People walk past a still screen | **Attract mode** plays real questions on its own, so the rules are visible from across the hall |
| No time for a tutorial | **Two buttons, one question.** The first card is the tutorial. No menus. |
| The line has to keep moving | **A clock on every question and one miss ends the run,** so runs are short. Difficulty climbs every 5, so even great players finish. |
| People in line learn the answers | **No repeats:** cards from the last 5 runs are held back |
| Unreliable venue Wi-Fi | **No API at runtime:** the deck is baked ahead of time, and a service worker keeps the game working offline |
| Fans have to care | **Real tier-1 pros and real 2026 numbers,** with Cloud9 players spotlighted |
| Something to take home | **A QR result card** saved to the player's phone, with no app or account |
| Staff need control without a developer | **`config.json`** (prize line, clock, difficulty, idle times) and hidden operator keys, documented in the [booth kit](BOOTH.md) |

We built it in small loops: decide how a player should feel, build it, test it with unit tests and a
headless browser that plays full runs, then adjust. The details are in "How we built it" below and in the
[AI workflow case study](AI-WORKFLOW.md).

## What it does

- **Pick a game:** VALORANT on the left button, League of Legends on the right.
- **Guess:** the left card shows a pro player or team and a real 2026 number, such as "1,978 kills in VCT 2026". Is the hidden card's number higher or lower? Every question is on a clock.
- **Rounds:** every 3-5 right answers (random) the stat changes with a full-screen "Round 2" card. One run might go kills per map → K/D at Masters → headshot % → kills at Champions. There are 29 different stats.
- **Climb:** every 5 in a row the two players get closer together in the ranking, the clock gets shorter and the sky moves from clear day to golden hour, dusk, night and orbit. A "5 in a row!" confetti burst and fanfare mark each step.
- **Fair higher or lower:** the direction is a coin flip on every question, so streaks like higher, higher, higher happen and players can't just alternate.
- **Cloud9 spotlight:** Cloud9 players and teams glow on their cards, and each round tends to open on one of them.
- **Leaderboard and prize line:** a daily top 10 per game where players type their gamer tag (with an offensive-word filter), and a configurable prize threshold that tells the player to show the screen to booth staff.
- **Take-home result card:** the run-over screen shows a QR code. Scanning it opens the player's card on their phone (gamer tag, streak, rank and date), ready to save as an image or share. No app, no account, no server-side storage.
- **Attract mode:** when nobody's playing, the screen plays itself with real cards: a number, a "?" that counts up, then "Higher" or "Lower". It teaches the game to people walking past. The first button press only wakes it.
- **Survives bad Wi-Fi:** after one visit online, a service worker keeps the whole game and its deck on the booth PC, so it keeps working through a network drop or a reboot.
- **Plays anywhere:** booth arcade buttons (a USB encoder sends ← and →), keyboard, mouse or touch. On phones the cards stack and you can swipe. Built for 16:9 booth screens and phones.

| | |
|---|---|
| ![A question](screenshots/2-question.png) | ![Round change](screenshots/3-round-change.png) |
| ![Streak milestone](screenshots/4-streak-milestone.png) | ![Run over with QR](screenshots/5-run-over-qr.png) |

## The data

Every name and number is real. Only tier-1 play is included, so a household name is never compared with a tier-2 player who just played more matches.

| | VALORANT | League of Legends |
|---|---|---|
| Source | vlr.gg stats tables for the 15 tier-1 VCT 2026 events | Leaguepedia Cargo API (CC BY-SA 3.0) |
| Events | Kickoff, Stage 1 and Stage 2 of all four partner leagues, Masters Santiago, Masters London, Champions | LCK, LPL, LEC, LCS, First Stand, MSI, Worlds, Esports World Cup |
| In the deck | 261 players from 50 teams (20+ maps) | 236 players (20+ games) and 44 teams |
| Levels | 14 | 15 |

- **Per-game stats** (kills per map, KDA, CS per minute, damage per round, win %) keep comparisons fair. A few season totals stay in for the big "wow" numbers.
- **International levels** (kills at Champions, K/D at Masters, KDA at Worlds, kills at MSI) give "I watched that" moments.
- **Each card shows the team the player played the season for,** not one they joined in the offseason.
- **The game never calls an API while it runs.** A Python pipeline builds one 5,386-card `cards.json` ahead of time, so the booth works on bad Wi-Fi and no key reaches the browser.

## How we built it

- **JetBrains Rider** was the IDE for the whole project:
  - **TypeScript** editing, navigation and refactoring for the game in `game/src`.
  - **Python** for the data pipeline in `pipeline/`.
  - **Database tools** to open the SQLite database the pipeline builds (`pipeline/public.sqlite`) and query the numbers behind each stat.
  - **HTTP Client:** `pipeline/sources.http` holds the Leaguepedia and vlr.gg requests the pipeline makes, so anyone can rerun them in one click and inspect a source before changing a parser.
  - **Terminal** for the tests, the headless-browser run-through and the deploy.
- **Game:** Vite + TypeScript, no framework and no game engine. All sound is synthesised with Web Audio, so there are no audio files to license. The sky, cards and animations are CSS, with a small canvas particle layer for confetti and sparks.
- **Dealer** (`game/src/dealer.ts`): picks each pair by **distance in the stat's ranking**, not by the ratio of the numbers. Ratios break on tightly bunched stats like K/D (0.8 to 1.35), but rank distance means the same in every stat. It flips a coin for the direction first, avoids ties as shown on screen, never repeats a card in a run, and avoids cards from the last few booth runs so people in line can't memorise answers.
- **Pipeline** (`pipeline/public_data.py`, Python standard library only): downloads politely (spaced requests, cached responses), loads everything into SQLite and turns SQL aggregates into cards. A validator checks every deck before it ships.
- **Tests:** 21 Vitest tests cover the dealer (no ties, no repeats, 3-5 answer rounds, a stat change every round, a fair coin flip with real streaks, early close calls, the difficulty curve) the attract-mode pairs and the gamer-tag filter. A headless-Chromium script plays complete runs by keyboard, mouse and touch, at desktop and phone sizes.
- **Deploy:** a static site on Vercel. `config.json` tunes the event without code changes: clock, difficulty bands, round length, prize line and idle reset.
- **AI assistance:** built with an AI coding agent as a pair-programmer, guided by project rules in `.junie/guidelines.md`. The full story, with what worked and what didn't, is in [AI-WORKFLOW.md](AI-WORKFLOW.md).
- **Booth kit:** parts list, offline setup, prize tips and a day-of checklist in [BOOTH.md](BOOTH.md).

## Challenges

- **Higher, lower, higher, lower.** Our first dealer alternated almost every time. After a "higher" the current card is big, so nearly every card far enough away is lower. Choosing the direction first, and measuring difficulty by rank instead of ratio, fixed it. Tests now check that consecutive answers match about half the time.
- **Tier 1 vs tier 2.** The first data pull mixed in Challengers and Ascension teams, whose players rack up more maps. "Maps played" then made a tier-2 player beat a world champion. We moved to per-event tier-1 tables and per-game stats.
- **Offseason transfers.** Players change teams in November, so we take each player's team from the events they actually played.
- **Rate limits and messy sources.** Leaguepedia rate-limits anonymous requests, so the pipeline caches every page and backs off. vlr.gg's tables give team tags, not names, so we read each team's page to show "Sentinels" instead of "SEN".

## Accomplishments we're proud of

- The whole game is two buttons. There's no tutorial, because the first card is the tutorial.
- Real stats from 497 tier-1 pros across both games, with a Cloud9 spotlight.
- A take-home result card without accounts or a backend.
- It keeps working offline at the booth, plays itself when idle, and looks right on a 16:9 TV and on a phone.

## What we learned

- Difficulty has to be measured in a way that means the same for every stat. Raw ratios don't.
- "Random" isn't always fair: a chained higher-or-lower game needs its direction chosen on purpose.
- Data scope matters as much as data accuracy for a fan game: people want names they recognise.

## What's next

- An official data feed (GRID): the repo already includes a GRID pipeline that builds the same deck format.
- More titles (Game Changers, Counter-Strike) and a live "this week" deck during events.
- An optional online leaderboard for events with several screens.

## Built with

TypeScript · Vite · Python · SQLite · Web Audio · Vercel · JetBrains Rider · Claude Code · Leaguepedia · vlr.gg

---

## Video (3 minutes or less)

The demo video is generated from the real game, with a trailer-style cold open, the game's own sound and
subtitles. The narration script, timings and how to record and mix the voice are in [VIDEO.md](VIDEO.md).


---

Updraft isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc. League of Legends stats from Leaguepedia (CC BY-SA 3.0); VALORANT stats from vlr.gg.
