#!/usr/bin/env python3
"""Build the real question deck from GRID data.

    GRID_API_KEY=... python3 pipeline/build_cards.py --since 2026-01-01 --until 2026-12-31

1. Lists every VALORANT and LoL series in the window (Central Data API).
2. Downloads each series' final state (Series State API), cached under pipeline/raw/.
3. Loads players and teams per game into pipeline/grid.sqlite. Open it in DataGrip to explore.
4. Turns SQL totals into cards and writes game/public/data/cards.json (validated before writing).

Use --offline to rebuild from the cache without calling GRID.
"""
from __future__ import annotations

import argparse
import json
import re
import sqlite3
from datetime import date
from pathlib import Path

import grid
from deck_format import STATS, write_deck

HERE = Path(__file__).resolve().parent
DB = HERE / "grid.sqlite"
OUT = HERE.parent / "game" / "public" / "data" / "cards.json"
MIN_GAMES = 8
C9 = re.compile(r"\bcloud\s*9\b|^c9\b", re.I)

SCHEMA = """
DROP TABLE IF EXISTS series; DROP TABLE IF EXISTS team_games; DROP TABLE IF EXISTS player_games;
CREATE TABLE series (series_id TEXT PRIMARY KEY, title TEXT, start TEXT, tournament TEXT);
CREATE TABLE team_games (
  series_id TEXT, game_id TEXT, title TEXT, team_id TEXT, team TEXT,
  won INTEGER, score INTEGER, rounds_won INTEGER, dragons INTEGER,
  PRIMARY KEY (game_id, team_id));
CREATE TABLE player_games (
  series_id TEXT, game_id TEXT, title TEXT, team_id TEXT, team TEXT, start TEXT,
  player_id TEXT, player TEXT, kills INTEGER, deaths INTEGER, assists INTEGER, character TEXT,
  PRIMARY KEY (game_id, player_id));
"""


def load(db: sqlite3.Connection, title: str, meta: dict, state: dict) -> None:
    s = state.get("seriesState") or {}
    sid = meta["id"]
    db.execute("INSERT OR REPLACE INTO series VALUES (?,?,?,?)",
               (sid, title, meta.get("startTimeScheduled"), (meta.get("tournament") or {}).get("name")))
    for g in s.get("games") or []:
        if not g.get("finished"):
            continue
        rounds: dict[str, int] = {}
        for seg in g.get("segments") or []:
            for t in seg.get("teams") or []:
                rounds[t["id"]] = rounds.get(t["id"], 0) + (1 if t.get("won") else 0)
        for t in g.get("teams") or []:
            dragons = sum((o.get("completionCount") or 0) for o in (t.get("objectives") or [])
                          if "dragon" in str(o.get("type", "")).lower())
            score = t.get("score")
            # VALORANT: rounds from segments when present, otherwise the map score is the rounds won.
            rw = rounds.get(t["id"], score if title == "VAL" else None)
            db.execute("INSERT OR REPLACE INTO team_games VALUES (?,?,?,?,?,?,?,?,?)",
                       (sid, g["id"], title, t["id"], t.get("name"), int(bool(t.get("won"))), score, rw,
                        dragons if t.get("objectives") is not None else None))
            for p in t.get("players") or []:
                db.execute("INSERT OR REPLACE INTO player_games VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                           (sid, g["id"], title, t["id"], t.get("name"), meta.get("startTimeScheduled"),
                            p["id"], p.get("name"), p.get("kills"), p.get("deaths"), p.get("killAssistsGiven"),
                            (p.get("character") or {}).get("name")))


# One query per stat. Each returns (id, name, team, value) rows.
PLAYER_BASE = """
WITH latest AS (
  SELECT player_id, player, team,
         ROW_NUMBER() OVER (PARTITION BY player_id ORDER BY start DESC) AS rn
  FROM player_games WHERE title = :title)
SELECT p.player_id, l.player, l.team, {expr} AS value
FROM player_games p JOIN latest l ON l.player_id = p.player_id AND l.rn = 1
WHERE p.title = :title
GROUP BY p.player_id HAVING COUNT(*) >= :min_games AND value IS NOT NULL AND value > 0
"""
TEAM_BASE = """
SELECT team_id, MAX(team), NULL, {expr} AS value
FROM team_games WHERE title = :title
GROUP BY team_id HAVING COUNT(*) >= :min_games AND value IS NOT NULL AND value > 0
"""
STAT_SQL = {
    "val_kills_total": (PLAYER_BASE, "SUM(p.kills)"),
    "val_kills_best_map": (PLAYER_BASE, "MAX(p.kills)"),
    "val_agents": (PLAYER_BASE, "COUNT(DISTINCT p.character)"),
    "val_assists": (PLAYER_BASE, "SUM(p.assists)"),
    "val_kd": (PLAYER_BASE, "ROUND(1.0 * SUM(p.kills) / MAX(SUM(p.deaths), 1), 2)"),
    "val_team_rounds": (TEAM_BASE, "SUM(rounds_won)"),
    "val_team_maps": (TEAM_BASE, "SUM(won)"),
    "lol_kills_total": (PLAYER_BASE, "SUM(p.kills)"),
    "lol_kills_best_game": (PLAYER_BASE, "MAX(p.kills)"),
    "lol_champions": (PLAYER_BASE, "COUNT(DISTINCT p.character)"),
    "lol_assists": (PLAYER_BASE, "SUM(p.assists)"),
    "lol_kda": (PLAYER_BASE, "ROUND(1.0 * (SUM(p.kills) + SUM(p.assists)) / MAX(SUM(p.deaths), 1), 1)"),
    "lol_team_wins": (TEAM_BASE, "SUM(won)"),
    "lol_team_dragons": (TEAM_BASE, "SUM(dragons)"),
}


def cards_from(db: sqlite3.Connection) -> list[dict]:
    cards: list[dict] = []
    for s in STATS:
        if s["id"] not in STAT_SQL:
            continue
        base, expr = STAT_SQL[s["id"]]
        rows = db.execute(base.format(expr=expr), {"title": s["title"], "min_games": MIN_GAMES}).fetchall()
        for rid, name, team, value in rows:
            if not name:
                continue
            c = {"id": f"g-{s['id']}-{rid}", "title": s["title"], "stat": s["id"], "kind": s["kind"],
                 "name": name, "value": value}
            if team:
                c["team"] = team
            if C9.search(team or name):
                c["c9"] = True
            cards.append(c)
        print(f"  {s['id']:<22} {len(rows):>4} cards")
    return cards


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--since", default=f"{date.today().year}-01-01")
    ap.add_argument("--until", default=date.today().isoformat())
    ap.add_argument("--offline", action="store_true", help="only use responses already cached in pipeline/raw")
    args = ap.parse_args()

    db = sqlite3.connect(DB)
    db.executescript(SCHEMA)
    for title in ("VAL", "LOL"):
        list_file = grid.RAW / f"series-{title}-{args.since}-{args.until}.json"
        if args.offline:
            series = json.loads(list_file.read_text())
        else:
            series = grid.list_series(title, args.since, args.until)
            list_file.parent.mkdir(parents=True, exist_ok=True)
            list_file.write_text(json.dumps(series))
        print(f"{title}: {len(series)} series")
        for i, meta in enumerate(series, 1):
            cache = grid.RAW / "series-state" / f"{meta['id']}.json"
            if args.offline and not cache.exists():
                continue
            try:
                load(db, title, meta, grid.series_state(meta["id"]))
            except grid.GridError as e:
                print(f"  skipped series {meta['id']}: {e}")
            if i % 25 == 0:
                print(f"  {i}/{len(series)}")
        db.commit()

    cards = cards_from(db)
    meta = {"source": "grid", "generated": date.today().isoformat(),
            "note": f"GRID official esports data, series from {args.since} to {args.until}."}
    write_deck(OUT, meta, STATS, cards)
    print(f"Wrote {len(cards)} cards to {OUT}")


if __name__ == "__main__":
    main()
