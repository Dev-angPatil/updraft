# Updraft: guidelines for AI coding agents (Junie, Claude Code and others)

Updraft is a two-button higher-or-lower booth game on real tier-1 esports stats (Cloud9 × JetBrains hackathon,
Category 3). These rules came out of building it; follow them in every change.

## Hard rules

- **Never invent data.** No made-up player names, teams or numbers anywhere, not even as placeholders or in
  tests. Every card comes from `game/public/data/cards.json`, which `pipeline/public_data.py` builds from real
  sources. Tests read that real file.
- **Two buttons.** All gameplay uses A (left: VALORANT / Higher) and B (right: League / Lower). Don't add a
  third input. The gamer-tag box is the only place that takes typing.
- **No runtime API calls.** The game only reads `cards.json` and `config.json`. Booth Wi-Fi is unreliable,
  and no API key may reach the browser.
- **No Riot assets.** No agent or champion art, names on cards, logos, or player photos. Keep the Riot
  disclaimer on the result page and in the README.
- **Tier 1 only** (VCT partner leagues, Masters and Champions; LCK, LPL, LEC, LCS and the internationals), and
  prefer per-map or per-game stats so comparisons are fair.

## Layout

- `game/`: Vite + TypeScript, no framework. `src/dealer.ts` picks the pairs (pure, tested),
  `src/main.ts` holds the screens and flow, `src/style.css` the look. Tunables live in `public/config.json`.
- `pipeline/`: Python standard library only. `public_data.py` downloads (cached in `raw/`), loads SQLite and
  writes cards; `validate.py` checks a deck before it ships. `sources.http` lets you try the sources in the
  JetBrains HTTP Client.
- `docs/`: submission write-up, video guide, booth kit, AI workflow case study.

## Before you finish a change

```bash
cd game && npx tsc --noEmit && npm test     # types and dealer and tag-filter tests
npm run dev & node tools/e2e.mjs            # plays a full run in headless Chromium
python3 pipeline/validate.py                # if you touched the deck
```

Check the 16:9 booth layout and a 390×844 phone layout. Respect `prefers-reduced-motion`.

## Style

- Plain, short UI copy. A passer-by must understand every screen in three seconds.
- Comments explain *why*, not what. Keep functions small; keep `dealer.ts` free of DOM code so it stays testable.
