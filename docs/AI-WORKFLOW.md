# How AI helped build Updraft: a case study

**Updraft** is a two-button higher-or-lower booth game on real tier-1 VALORANT and League of Legends stats,
built for the Cloud9 × JetBrains "Sky's The Limit" hackathon (Category 3).
Play it at https://updraft-navy.vercel.app · code at https://github.com/Dev-angPatil/updraft

One developer and an AI coding agent built it in **JetBrains Rider**: the game in TypeScript, the data pipeline
in Python, and a SQLite database in between. This page covers how the work was split, five problems the AI
helped solve, and what we'd tell the next team.

<!-- TODO(you): add 2-3 screenshots here: Rider with the project open, the AI agent's chat or diff inside the IDE,
     and the Database tool window on pipeline/public.sqlite. Save them in docs/screenshots/workflow-*.png. -->

## The split: the human decides, the AI builds and checks

| The developer decided | The AI agent did |
|---|---|
| The idea: higher or lower, two buttons, VALORANT left, League right | Picked the stack (Vite + TypeScript, no framework; Python standard library) and scaffolded it |
| Every run must cycle through at least 3 different stats | Wrote the dealer that picks the pairs, and the tests that pin its rules down |
| Real players and real numbers only. Tier 1 only. | Wrote the scrapers, caching and backoff, the SQLite model, and the deck validator |
| Typed gamer tags instead of 3-letter arcade initials | Built the leaderboard, the offensive-word filter and the QR result cards |
| The look ("very minimal"), the demo-video style, narrating it in their own voice | Played the game in a headless browser to test it, and recorded and cut the demo video from real gameplay |

The pattern that worked was **short loops**. The developer describes what a player should feel. The agent
builds it, runs the tests, plays it in a real browser, and shows screenshots. The developer reacts. Most
features took one or two loops.

The first day (13 December 2026) went from an empty folder to a deployed, playable game on real 2026 stats:
three commits, the last one with the leaderboard filter, the Riot disclaimer and the submission write-up.

## Five problems and how they were solved

### 1. "Those players aren't real": the AI invented sample data

**What happened:** to get something on screen fast, the first build used a sample deck of made-up players and
numbers. For a fan game that's worse than nothing. Fans spot a fake stat at once, and a real name next to
a made-up number is misinformation.

**The fix:** the developer rejected it outright, and that became the project's first hard rule: *no invented
names or numbers anywhere, not even as placeholders or in tests*. The agent replaced the sample with a real
pipeline (Leaguepedia's Cargo API for League, vlr.gg's event stats for VALORANT). It added a validator that
checks every deck before it ships, deleted the sample deck, and pointed the tests at the real `cards.json`.
The rule now lives in [`.junie/guidelines.md`](../.junie/guidelines.md), so any agent working on the repo
starts from it.

**Lesson:** AI agents fill gaps with plausible content. Write down the things that must never be faked,
where the agent reads them every time.

### 2. The dealer that always alternated

**What happened:** the first dealer picked the next card by how far its number was from the current one (a
ratio). In play, the answers went higher, lower, higher, lower. After a "higher" the current card is big, so
almost every card far enough away is lower. Players could beat it by alternating.

**How the AI helped:** the agent traced the cause from the maths, not by guessing. It changed the design in two ways:
- **Choose the direction first,** with a fair coin flip, then find a card in that direction.
- **Measure difficulty by distance in the stat's ranking,** not by the ratio of the numbers. Ratios break on
  tightly bunched stats like K/D (0.8 to 1.35), while rank distance means the same thing in every stat.

It added tests that check consecutive answers match about half the time and that streaks happen. The dealer
(`game/src/dealer.ts`) has no DOM code, so it's fully testable.

**Lesson:** describe the symptom a player would feel, and let the agent find the cause and prove the fix with a test.

### 3. Tier 2 players beating world champions

**What happened:** the first data pull mixed in Challengers and Ascension teams. Tier-2 players play more
maps, so on "maps played" an unknown player beat a world champion, which wasn't fun.

**The fix:** the developer set the scope (tier 1 only). The agent rebuilt the VALORANT side from vlr.gg's
per-event tables for the 15 tier-1 VCT 2026 events, and the League side from LCK, LPL, LEC, LCS and the
internationals. It moved most questions to per-map and per-game stats, and took each player's team from the
events they actually played, so offseason transfers don't show the wrong team.

### 4. Messy, rate-limited sources

**What happened:** Leaguepedia rate-limits anonymous requests. vlr.gg has no API, only HTML tables, and they
show team tags ("SEN"), not names ("Sentinels").

**How the AI helped:** the agent wrote a pipeline that spaces its requests, caches every response on disk
(so each page downloads once), and backs off on errors. It also stops loudly if a vlr.gg table ever changes
shape, instead of silently shipping wrong numbers. To get full team names it reads each team's own page.
The requests are collected in [`pipeline/sources.http`](../pipeline/sources.http), so they can be rerun in
Rider's HTTP Client and the raw responses inspected before touching a parser.

### 5. Checking the claims, not just the code

**What happened:** while preparing the submission, the agent was asked to make the project booth-ready. The
README said the build "works from any folder or USB stick". Before repeating that claim in the booth guide,
the agent tested it: it opened the build from a file in headless Chromium. The game stuck on "Loading
questions…", because browsers block a page opened from a file from loading its own data.

**The fix:**
- **A service worker,** so after one online visit the booth keeps working with no network, even after a reload.
- **An automated test** that loads the site, kills the server, reloads, and plays a run.
- **Corrected README,** with the right way to run from a USB stick (`npm run preview`).

In the same pass it added an **attract mode**, a self-playing demo with real cards for when nobody's at the booth.

**Lesson:** have the agent verify what the docs promise, not only what the tests cover.

## Beyond the code: the demo video

The demo video is made by a script, not a screen recorder. `game/tools/video/record.mjs` plays real runs in
Chromium at 1080p and records the screen and the game's own Web Audio. `edit.py` cuts a trailer-style video
with subtitles timed to the narration script. The developer records the voice, and one command mixes it in
(cleaned, ducked under the game sound, normalised to YouTube's loudness). Change a line of the script and the
footage is re-recorded to fit. The agent built this. The developer chose the style and did the voice.

## Where JetBrains tools fit

- **Rider** was the one IDE for all three languages in play: TypeScript, Python and SQL.
- **Database tools** opened `pipeline/public.sqlite`, so the numbers behind a surprising card could be checked against the source rows.
- **The HTTP Client** keeps the data sources one click away (`pipeline/sources.http`).
- **`.junie/guidelines.md`** gives any agent the project's rules before it starts work: never fake data, two buttons only, no runtime API calls, no Riot assets.

<!-- TODO(you): describe your own JetBrains AI use here, in your words, with a screenshot each. For example:
     - which feature you built or reviewed with Junie or AI Assistant in Rider/WebStorm, and what it got right or wrong
     - whether you ran the AI agent inside the IDE (plugin / AI chat) and what the IDE added (diff review, inspections)
     Only include what you actually did. -->

## By the numbers

- **Real data:** 5,386 cards from 497 tier-1 pros and 44 teams, across 29 stats.
- **Tests:** 21 unit tests on the dealer, the attract-mode pairs and the gamer-tag filter, plus an end-to-end
  run in headless Chromium by keyboard, mouse and touch, at desktop and phone sizes.
- **Offline check:** an automated test reloads the game with the server down and plays a run.
- **Dependencies:** one runtime library (a QR code generator) plus fonts. The pipeline uses only Python's standard library.

## What we'd tell the next team

1. **Write the rules down first.** Our most important line, "never invent data", came from a mistake. Put it in
   `.junie/guidelines.md` on day one.
2. **Let the AI test in a real browser.** Unit tests caught the dealer bug. Only a real browser caught the
   offline bug and the layout problems.
3. **Keep the decisions human.** The agent is fast at building and checking. What makes the game fun (two
   buttons, tier 1 only, a stat change every few answers) came from a person watching it being played.
