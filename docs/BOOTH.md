# Updraft booth kit

Everything needed to run Updraft at a Cloud9 booth or event: parts, setup, and what to do on the day.
Setup takes about 10 minutes, and no software install is needed on the booth PC beyond a browser.

## What you need

| Item | Notes | Rough cost |
|---|---|---|
| Screen | Any 16:9 TV or monitor. Portrait screens and tablets work too. | at the venue |
| PC | Anything that runs a current Chrome or Chromium: a mini PC or a laptop | at the venue |
| 2 arcade buttons + zero-delay USB encoder | Sold as one kit. The encoder shows up as a keyboard, so no drivers. Blue for the left button, white for the right fits the sky look. | ~$20-30 |
| USB keyboard | For gamer tags on the top-10 board. A small one on a stand is enough. | ~$15 |
| Optional: a printed sign | "Higher or lower? Two buttons. Real pro stats." and the QR to the public site | |

### Wire the buttons

1. Plug each button into the encoder.
2. Map the left button to **← (Left arrow)** and the right button to **→ (Right arrow)**. Most encoders ship
   with configurable keys; ↑/↓ and A/D also work.
3. Open any text box and press each button to check it.

## Set up the PC

### Option A: the public site (simplest)

```bash
chromium --kiosk --app=https://updraft-navy.vercel.app
```

On Windows, add `--kiosk --app=https://updraft-navy.vercel.app` to a Chrome shortcut.

**Load it once with Wi-Fi.** After that the game works fully offline, even if the venue network drops and the
PC restarts: a service worker keeps the game, the deck and the fonts on the PC.

### Option B: your own copy (no internet at all, or a custom config)

```bash
cd game
npm install
npm run build
npm run preview -- --host --port 4173     # serves game/dist
chromium --kiosk --app=http://localhost:4173
```

You can copy `game/dist` to a USB stick, but serve it with any static server, for example
`npm run preview` or `python3 -m http.server`. Opening `index.html` straight from the stick doesn't work,
because browsers block a page opened from a file from loading its own data.

## Tune it for the event

Edit `game/public/config.json` (or `dist/config.json` on a built copy) and reload. No code changes.

| Setting | What it does | Default |
|---|---|---|
| `prizeLine` | Streak that shows "Prize unlocked! Show this screen to the booth team" | 12 |
| `seconds` | Clock per difficulty step | 8, 7, 6, 5, 4 |
| `gaps` | How close the two players are in the stat's ranking per step (smaller = harder) | |
| `roundLength` | Right answers before the stat changes (min, max) | 3-5 |
| `closeCallChance` | Share of early questions that are surprise close calls | 0.2 |
| `idleSeconds` | Seconds on the run-over screen before it returns to the title | 20 |
| `attractSeconds` | Seconds on the title screen before the self-playing demo starts (0 = off) | 25 |
| `recentRunsNoRepeat` | Runs whose cards are avoided, so people in line can't learn the answers | 5 |
| `shareUrl` | Where the result-card QR points | the public site |

**Prize line tips:** the clock and the gaps get tighter every 5 right answers, so 12 takes a strong run.
Watch the first hour and adjust: lower it (8-10) for more frequent small prizes, raise it (15+) for one big one.

## Operator keys

Hidden from players. Use the USB keyboard.

| Keys | Action |
|---|---|
| Ctrl+Shift+F | Fullscreen on/off |
| Ctrl+Shift+M | Sound on/off |
| Ctrl+Shift+L | Clear today's leaderboard |

The board resets at midnight on its own and keeps the last 14 days on the PC.

## On the day

- **Attract mode:** after 25 seconds with nobody playing, the screen plays itself: real cards, a "?" that
  counts up to the answer, then "Higher" or "Lower". The first button press only wakes it, so nobody
  starts a game by accident.
- **A run** is short: every question is on an 8-second clock or less, and one miss ends it.
- **Queue tip:** people waiting can watch and learn the rules, but they won't see the same cards: the last
  five runs' cards are held back.
- **Take-home card:** after a run, players scan the QR code with their phone to save a result card image.
  Nothing is stored on a server and no account is needed.
- **Gamer tags** go through an offensive-word filter. If something slips through, Ctrl+Shift+L clears
  today's board.

## Before doors open: checklist

- [ ] Both buttons work on the title screen (left = VALORANT, right = League of Legends)
- [ ] Sound level is right (the game's own sounds, no music)
- [ ] Fullscreen (Ctrl+Shift+F), cursor moved off screen
- [ ] Prize line set in `config.json` and the prize ready at the desk
- [ ] Wi-Fi off test: unplug the network, reload, play a run
- [ ] Scan a result QR with a phone once
- [ ] Clear yesterday's test scores (Ctrl+Shift+L)
