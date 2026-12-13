#!/usr/bin/env python3
"""Write a sample deck of invented players and teams to game/public/data/cards.json.

Every name and number in this deck is made up. It lets the game run before
GRID data access is set up. The real deck comes from build_cards.py and uses
the exact same format, so the game does not care which one it loads.

    python3 pipeline/sample_deck.py
"""
from __future__ import annotations

import random
from datetime import date
from pathlib import Path

from deck_format import STATS, write_deck

OUT = Path(__file__).resolve().parent.parent / "game" / "public" / "data" / "cards.json"
rng = random.Random(2026)

# Invented team names. None of these are real esports organisations.
TEAMS = {
    "VAL": ["Harbor Owls", "Iron Lynx", "Static Foxes", "Northwind", "Blue Ember", "Paper Kites",
            "Glass Ravens", "Quiet Storm", "Lantern Six", "Copper Wolves", "Night Ferry", "Salt Hawks",
            "Velvet Engine", "Signal Bay", "Ash Cobras", "Tidewater"],
    "LOL": ["Granite Tigers", "Silver Orchard", "Moonlit Herons", "Rust Comets", "Polar Drift",
            "Ember Crowns", "Hollow Pines", "Marble Sharks", "Thunder Atlas", "Coral Vanguard",
            "Saffron Ghosts", "Iron Meadow", "Cobalt Kings", "Driftwood", "Neon Monks", "Stone Lanterns"],
}

# Handles are built from syllables so they read like gamer tags without copying real players.
HEAD = ["vel", "dra", "kai", "syr", "tav", "rin", "zel", "quo", "bry", "fen", "lux", "nym", "pax",
        "cor", "vix", "ral", "tem", "hux", "ory", "jax", "sev", "wyn", "bal", "mir", "osk", "tru"]
TAIL = ["mox", "eth", "ova", "ix", "ar", "en", "is", "ul", "ek", "yn", "os", "ira", "ast", "um",
        "el", "ko", "zu", "ane"]


def handles(n: int) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    while len(out) < n:
        h = (rng.choice(HEAD) + rng.choice(TAIL)).capitalize()
        if h not in seen:
            seen.add(h)
            out.append(h)
    return out


def val_cards() -> list[dict]:
    cards: list[dict] = []
    names = iter(handles(len(TEAMS["VAL"]) * 5))
    for team in TEAMS["VAL"]:
        maps = rng.randint(14, 44)
        win_rate = rng.uniform(0.3, 0.75)
        cards += [
            card("VAL", "val_team_rounds", "team", team, None, round(maps * rng.uniform(10.5, 12.6))),
            card("VAL", "val_team_maps", "team", team, None, max(3, round(maps * win_rate))),
        ]
        for _ in range(5):
            name = next(names)
            played = max(10, maps - rng.randint(0, 4))
            kpm = min(22.0, max(10.5, rng.gauss(15.5, 2.2)))
            kills = round(played * kpm)
            deaths = round(played * rng.uniform(12.5, 17.5))
            cards += [
                card("VAL", "val_kills_total", "player", name, team, kills),
                card("VAL", "val_kills_best_map", "player", name, team, min(40, max(18, round(kpm * 1.7 + rng.randint(-3, 6))))),
                card("VAL", "val_agents", "player", name, team, rng.choice([2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9])),
                card("VAL", "val_assists", "player", name, team, round(played * rng.uniform(3.0, 9.0))),
                card("VAL", "val_kd", "player", name, team, round(kills / deaths, 2)),
            ]
    return cards


def lol_cards() -> list[dict]:
    cards: list[dict] = []
    names = iter(handles(len(TEAMS["LOL"]) * 5))
    # Kills and assists per game differ a lot by role, which keeps the comparisons interesting.
    roles = [(2.5, 5.5), (2.8, 8.5), (3.6, 6.5), (4.2, 5.8), (0.9, 11.5)]
    for team in TEAMS["LOL"]:
        games = rng.randint(18, 48)
        cards += [
            card("LOL", "lol_team_wins", "team", team, None, max(4, round(games * rng.uniform(0.3, 0.78)))),
            card("LOL", "lol_team_dragons", "team", team, None, round(games * rng.uniform(1.2, 3.0))),
        ]
        for kpg, apg in roles:
            name = next(names)
            k_rate = max(0.4, rng.gauss(kpg, kpg * 0.18))
            kills = max(5, round(games * k_rate))
            assists = round(games * max(2.0, rng.gauss(apg, 1.2)))
            deaths = max(10, round(games * rng.uniform(1.8, 3.2)))
            cards += [
                card("LOL", "lol_kills_total", "player", name, team, kills),
                card("LOL", "lol_kills_best_game", "player", name, team, min(17, max(3, round(k_rate * 2.4 + rng.randint(0, 4))))),
                card("LOL", "lol_champions", "player", name, team, rng.randint(5, 19)),
                card("LOL", "lol_assists", "player", name, team, assists),
                card("LOL", "lol_kda", "player", name, team, round((kills + assists) / deaths, 1)),
            ]
    return cards


def card(title: str, stat: str, kind: str, name: str, team: str | None, value: float) -> dict:
    slug = name.lower().replace(" ", "-")
    c = {"id": f"s-{stat}-{slug}", "title": title, "stat": stat, "kind": kind, "name": name, "value": value}
    if team:
        c["team"] = team
    return c


def main() -> None:
    cards = val_cards() + lol_cards()
    meta = {
        "source": "sample",
        "generated": date.today().isoformat(),
        "note": "Invented players, teams and numbers for development. Not real stats.",
    }
    write_deck(OUT, meta, STATS, cards)
    print(f"Wrote {len(cards)} sample cards to {OUT}")


if __name__ == "__main__":
    main()
