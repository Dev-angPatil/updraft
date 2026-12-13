"""The deck format shared by the sample deck, the GRID builder and the validator.

A deck is one JSON file the game loads at start:

    {
      "meta":  {"source": "grid" | "sample", "generated": "YYYY-MM-DD", "note": "..."},
      "stats": [{"id", "title", "kind", "label", "decimals"}, ...],
      "cards": [{"id", "title", "stat", "kind", "name", "team"?, "c9"?, "value"}, ...]
    }

Each stat becomes one "level" in the game. A run shuffles the stats of the
chosen title and plays them in sets of five, so every stat needs enough cards.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

# Labels read after the number on a card: "412" / "kills this season".
STATS: list[dict] = [
    # VALORANT: vlr.gg, the 15 VCT 2026 tier-1 events
    {"id": "val_kills_total", "title": "VAL", "kind": "player", "label": "kills in VCT 2026", "decimals": 0},
    {"id": "val_kills_per_map", "title": "VAL", "kind": "player", "label": "kills per map in VCT 2026", "decimals": 1},
    {"id": "val_assists_per_map", "title": "VAL", "kind": "player", "label": "assists per map in VCT 2026", "decimals": 1},
    {"id": "val_first_kills_per_map", "title": "VAL", "kind": "player", "label": "first kills per map in VCT 2026", "decimals": 1},
    {"id": "val_kills_best_map", "title": "VAL", "kind": "player", "label": "kills in their best map of VCT 2026", "decimals": 0},
    {"id": "val_kd", "title": "VAL", "kind": "player", "label": "K/D ratio in VCT 2026", "decimals": 2},
    {"id": "val_acs", "title": "VAL", "kind": "player", "label": "average combat score in VCT 2026", "decimals": 0},
    {"id": "val_adr", "title": "VAL", "kind": "player", "label": "damage per round in VCT 2026", "decimals": 0},
    {"id": "val_hs", "title": "VAL", "kind": "player", "label": "% headshots in VCT 2026", "decimals": 0},
    {"id": "val_clutches", "title": "VAL", "kind": "player", "label": "clutches won in VCT 2026", "decimals": 0},
    {"id": "val_champs_kills", "title": "VAL", "kind": "player", "label": "kills at Champions 2026", "decimals": 0},
    {"id": "val_champs_acs", "title": "VAL", "kind": "player", "label": "average combat score at Champions 2026", "decimals": 0},
    {"id": "val_masters_kd", "title": "VAL", "kind": "player", "label": "K/D ratio at Masters 2026", "decimals": 2},
    {"id": "val_masters_best_map", "title": "VAL", "kind": "player", "label": "kills in their best map at Masters 2026", "decimals": 0},
    # League of Legends: Leaguepedia, LCK/LPL/LEC/LCS + internationals, 2026
    {"id": "lol_kills_total", "title": "LOL", "kind": "player", "label": "kills in 2026", "decimals": 0},
    {"id": "lol_kills_per_game", "title": "LOL", "kind": "player", "label": "kills per game in 2026", "decimals": 1},
    {"id": "lol_assists_per_game", "title": "LOL", "kind": "player", "label": "assists per game in 2026", "decimals": 1},
    {"id": "lol_kills_best_game", "title": "LOL", "kind": "player", "label": "kills in their best game of 2026", "decimals": 0},
    {"id": "lol_kda", "title": "LOL", "kind": "player", "label": "KDA in 2026", "decimals": 1},
    {"id": "lol_champions", "title": "LOL", "kind": "player", "label": "different champions played in 2026", "decimals": 0},
    {"id": "lol_cs_min", "title": "LOL", "kind": "player", "label": "CS per minute in 2026", "decimals": 1},
    {"id": "lol_dmg_min", "title": "LOL", "kind": "player", "label": "damage to champions per minute in 2026", "decimals": 0},
    {"id": "lol_vision", "title": "LOL", "kind": "player", "label": "vision score per game in 2026", "decimals": 1},
    {"id": "lol_team_winrate", "title": "LOL", "kind": "team", "label": "% of games won in 2026", "decimals": 0},
    {"id": "lol_team_dragons", "title": "LOL", "kind": "team", "label": "dragons per game in 2026", "decimals": 1},
    {"id": "lol_team_towers", "title": "LOL", "kind": "team", "label": "towers destroyed per game in 2026", "decimals": 1},
    {"id": "lol_worlds_kills", "title": "LOL", "kind": "player", "label": "kills at Worlds 2026", "decimals": 0},
    {"id": "lol_worlds_kda", "title": "LOL", "kind": "player", "label": "KDA at Worlds 2026", "decimals": 1},
    {"id": "lol_msi_kills", "title": "LOL", "kind": "player", "label": "kills at MSI 2026", "decimals": 0},
]

TITLES = ("VAL", "LOL")
MIN_CARDS_PER_STAT = 8      # must match minCardsPerStat in game/public/config.json
MIN_STATS_PER_TITLE = 3     # the game needs at least three levels per title


def problems(deck: dict) -> list[str]:
    """Return everything wrong with a deck. An empty list means it is good to ship."""
    out: list[str] = []
    stats = {s["id"]: s for s in deck.get("stats", [])}
    ids: set[str] = set()
    per_stat: dict[str, set[float]] = {k: set() for k in stats}
    for c in deck.get("cards", []):
        cid = c.get("id")
        if cid in ids:
            out.append(f"duplicate card id {cid}")
        ids.add(cid)
        s = stats.get(c.get("stat"))
        if not s:
            out.append(f"{cid}: unknown stat {c.get('stat')}")
            continue
        v = c.get("value")
        if not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v) or v <= 0:
            out.append(f"{cid}: value must be a positive number, got {v!r}")
            continue
        if c.get("title") != s["title"] or c.get("kind") != s["kind"]:
            out.append(f"{cid}: title/kind do not match stat {s['id']}")
        if not str(c.get("name", "")).strip():
            out.append(f"{cid}: missing name")
        per_stat[s["id"]].add(round(v, s["decimals"]))
    for t in TITLES:
        playable = [k for k, s in stats.items() if s["title"] == t and len(per_stat[k]) >= MIN_CARDS_PER_STAT]
        if len(playable) < MIN_STATS_PER_TITLE:
            out.append(f"{t}: only {len(playable)} playable stats (need {MIN_STATS_PER_TITLE}, each with "
                       f"{MIN_CARDS_PER_STAT}+ distinct values)")
    return out


def write_deck(path: Path, meta: dict, stats: list[dict], cards: list[dict]) -> None:
    used = {c["stat"] for c in cards}
    deck = {"meta": meta, "stats": [s for s in stats if s["id"] in used], "cards": cards}
    bad = problems(deck)
    if bad:
        raise SystemExit("Deck failed validation:\n  " + "\n  ".join(bad[:30]))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(deck, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
