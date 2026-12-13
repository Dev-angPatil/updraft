#!/usr/bin/env python3
"""Build the question deck from public pro stats (no API key needed).

    python3 pipeline/public_data.py            # download what is missing, then build
    python3 pipeline/public_data.py --offline  # rebuild from the cache only

Tier 1 only, so a well-known pro is never compared with a tier-2 player who just played more matches.
League of Legends: Leaguepedia (lol.fandom.com, CC BY-SA 3.0) Cargo API, every 2026 game of LCK, LPL,
  LEC and LCS plus First Stand, MSI, Worlds and the Esports World Cup, one row per player per game.
VALORANT: vlr.gg's per-event stats for the 15 VCT 2026 tier-1 events (the four partner leagues'
  Kickoff and Stages, both Masters, Champions), one row per player per event.
Most stats are per map / per game so players who simply played more matches don't win every question;
a few season totals stay for the big numbers, and some levels cover only the international events.

Downloads are cached under pipeline/raw/ so the sites are asked only once; requests are spaced out.
Writes game/public/data/cards.json, validated first.
"""
from __future__ import annotations

import argparse
import gzip
import html
import json
import re
import sqlite3
import time
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

from deck_format import STATS, write_deck

HERE = Path(__file__).resolve().parent
RAW = HERE / "raw"
DB = HERE / "public.sqlite"
OUT = HERE.parent / "game" / "public" / "data" / "cards.json"
YEAR = 2026
C9 = re.compile(r"\bcloud\s*9\b|^c9\b", re.I)
UA_API = "updraft-hackathon-deckbuilder/0.2 (offline stats snapshot)"
UA_WEB = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"

LOL_LEAGUES = {
    "LoL Champions Korea", "LoL EMEA Championship", "Tencent LoL Pro League",
    "League of Legends Championship Series",
    "First Stand", "Mid-Season Invitational", "World Championship", "Esports World Cup",
}
# Leaguepedia OverviewPage -> short event key for the international-only levels.
LOL_INTL = {"2026 Season World Championship/Main Event": "worlds", "2026 Mid-Season Invitational": "msi",
            "2026 First Stand": "first_stand", "Esports World Cup 2026": "ewc"}
LOL_MIN_GAMES = 20        # season levels
LOL_MIN_INTL_GAMES = 4    # one-event levels

# vlr.gg event id -> (slug, event key). Order is chronological-ish; the latest event a player
# appears in decides the team shown on their card.
VAL_EVENTS = {
    2682: ("vct-2026-americas-kickoff", "kickoff"), 2683: ("vct-2026-pacific-kickoff", "kickoff"),
    2684: ("vct-2026-emea-kickoff", "kickoff"), 2685: ("vct-2026-china-kickoff", "kickoff"),
    2760: ("valorant-masters-santiago-2026", "masters"),
    2775: ("vct-2026-pacific-stage-1", "stage"), 2860: ("vct-2026-americas-stage-1", "stage"),
    2863: ("vct-2026-emea-stage-1", "stage"), 2864: ("vct-2026-china-stage-1", "stage"),
    2765: ("valorant-masters-london-2026", "masters"),
    2776: ("vct-2026-pacific-stage-2", "stage"), 2976: ("vct-2026-emea-stage-2", "stage"),
    2977: ("vct-2026-americas-stage-2", "stage"), 2978: ("vct-2026-china-stage-2", "stage"),
    2766: ("valorant-champions-2026", "champions"),
}
VAL_MIN_MAPS = 20         # season levels
VAL_MIN_INTL_MAPS = 4     # one-event levels

OFFLINE = False
_opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor())


def fetch(url: str, cache: Path, ua: str, pause: float) -> str:
    if cache.exists():
        return cache.read_text(encoding="utf-8")
    if OFFLINE:
        raise FileNotFoundError(cache)
    for attempt in range(6):
        req = urllib.request.Request(url, headers={"User-Agent": ua, "Accept-Encoding": "gzip"})
        try:
            with _opener.open(req, timeout=60) as res:
                body = res.read()
                if res.headers.get("Content-Encoding") == "gzip":
                    body = gzip.decompress(body)
            text = body.decode("utf-8")
            if '"error"' in text[:200] and "ratelimited" in text[:400]:
                raise OSError("rate limited")
            break
        except OSError as e:
            wait = 45 * (attempt + 1)
            print(f"    retry in {wait}s ({e})")
            time.sleep(wait)
    else:
        raise SystemExit(f"could not download {url}")
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(text, encoding="utf-8")
    time.sleep(pause)
    return text


# ---------------------------------------------------------------- League of Legends (Leaguepedia)

def cargo(name: str, **params: str) -> list[dict]:
    """Every row of a Cargo query, 500 at a time."""
    rows: list[dict] = []
    offset = 0
    while True:
        q = {"action": "cargoquery", "format": "json", "limit": "500", "offset": str(offset), **params}
        url = "https://lol.fandom.com/api.php?" + urllib.parse.urlencode(q)
        page = json.loads(fetch(url, RAW / "leaguepedia" / f"{name}-{offset}.json", UA_API, 8.0))
        if "error" in page:
            raise SystemExit(f"Leaguepedia error: {page['error']}")
        got = [r["title"] for r in page.get("cargoquery", [])]
        rows += got
        if len(got) < 500:
            return rows
        offset += 500


def num(v) -> float | None:
    try:
        return float(str(v).replace(",", "").rstrip("%"))
    except (TypeError, ValueError):
        return None


def load_lol(db: sqlite3.Connection) -> None:
    tours = cargo(f"tournaments-{YEAR}", tables="Tournaments", fields="OverviewPage,League",
                  where=f'Year={YEAR} AND TournamentLevel="Primary" AND IsQualifier=0')
    pages = sorted({t["OverviewPage"] for t in tours if t["League"] in LOL_LEAGUES})
    print(f"LoL: {len(pages)} tier-1 tournaments")
    for page in pages:
        slug = re.sub(r"[^A-Za-z0-9]+", "_", page)
        where = f'OverviewPage="{page}"'
        event = LOL_INTL.get(page, "league")
        games = cargo(f"games-{slug}", tables="ScoreboardGames",
                      fields="GameId,Team1,Team2,WinTeam,Team1Dragons,Team2Dragons,Team1Barons,Team2Barons,"
                             "Team1Towers,Team2Towers,Gamelength_Number,DateTime_UTC",
                      where=where)
        players = cargo(f"players-{slug}", tables="ScoreboardPlayers",
                        fields="GameId,Link,Team,Champion,Kills,Deaths,Assists,CS,Gold,DamageToChampions,"
                               "VisionScore,PlayerWin,DateTime_UTC",
                        where=where)
        for g in games:
            for side in ("1", "2"):
                team = g.get(f"Team{side}")
                if not team:
                    continue
                db.execute("INSERT OR REPLACE INTO lol_team_games VALUES (?,?,?,?,?,?,?,?,?)",
                           (g["GameId"], team, event, g.get("DateTime UTC"), int(g.get("WinTeam") == team),
                            num(g.get(f"Team{side}Dragons")), num(g.get(f"Team{side}Barons")),
                            num(g.get(f"Team{side}Towers")), num(g.get("Gamelength Number"))))
        lengths = {g["GameId"]: num(g.get("Gamelength Number")) for g in games}
        for p in players:
            if not p.get("Link"):
                continue
            db.execute("INSERT OR REPLACE INTO lol_player_games VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                       (p["GameId"], p["Link"], p.get("Team"), event, p.get("DateTime UTC"), p.get("Champion"),
                        num(p.get("Kills")), num(p.get("Deaths")), num(p.get("Assists")), num(p.get("CS")),
                        num(p.get("Gold")), num(p.get("DamageToChampions")), num(p.get("VisionScore")),
                        lengths.get(p["GameId"])))
        print(f"  {page}: {len(games)} games")
    db.commit()


# ---------------------------------------------------------------- VALORANT (vlr.gg)

VLR = "https://www.vlr.gg"
VLR_COLS = ["Player", "Agent", "Maps", "Rnd", "R", "ACS", "K:D", "KAST", "ADR", "KPR", "APR", "FK:FD",
            "FK%", "FD%", "HS%", "CL%", "CL", "KMAX", "K", "D", "A", "FK", "FD"]


def text_of(fragment: str) -> str:
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", fragment)).split())


def vlr_event(eid: int, slug: str) -> list[dict]:
    """Every player row of one event's stats table (vlr.gg lists them all on one page)."""
    s = fetch(f"{VLR}/event/stats/{eid}/{slug}?min_rounds=0", RAW / "vlr" / "events" / f"{eid}.html", UA_WEB, 1.5)
    table = s[s.find("<table"):s.find("</table>")]
    heads = [text_of(h).replace(" ", "") for h in re.findall(r"<th[^>]*>(.*?)</th>", table, re.S)]
    if heads[:len(VLR_COLS)] != VLR_COLS:
        raise SystemExit(f"vlr.gg table changed for event {eid}: {heads}")
    rows = []
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", table, re.S)[1:]:
        tds = re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)
        link = re.search(r'href="/player/(\d+)/', tr)
        name = re.search(r'st-pl-name[^>]*>([^<]*)', tr)
        team = re.search(r'st-pl-country[^>]*>([^<]*)', tr)
        if not (link and name) or len(tds) < len(VLR_COLS):
            continue
        r = {"id": link.group(1), "name": html.unescape(name.group(1)).strip(),
             "team": html.unescape(team.group(1)).strip() if team else None}
        for col, td in zip(VLR_COLS[2:], tds[2:]):
            r[col] = text_of(td)
        rows.append(r)
    return rows


_team_pages: dict[str, tuple[str, str]] = {}


def vlr_team_names(eid: int, slug: str) -> dict[str, str]:
    """Tag -> full team name for the teams at one event ("SEN" -> "Sentinels")."""
    s = fetch(f"{VLR}/event/{eid}/{slug}", RAW / "vlr" / "event-pages" / f"{eid}.html", UA_WEB, 1.5)
    # Teams are linked from the event's stage pages (group stage, play-ins, playoffs...).
    for stage in sorted(set(re.findall(rf'href="/event/{eid}/{re.escape(slug)}/([a-z0-9-]+)"', s))):
        s += fetch(f"{VLR}/event/{eid}/{slug}/{stage}", RAW / "vlr" / "event-pages" / f"{eid}-{stage}.html", UA_WEB, 1.5)
    names: dict[str, str] = {}
    for tid, tslug in sorted(set(re.findall(r'href="/team/(\d+)/([^"/?]+)"', s))):
        if tid not in _team_pages:
            t = fetch(f"{VLR}/team/{tid}/{tslug}", RAW / "vlr" / "teams" / f"{tid}.html", UA_WEB, 1.5)
            name = re.search(r'<h1 class="wf-title"[^>]*>\s*([^<]+?)\s*<', t)
            tag = re.search(r'team-header-tag"[^>]*>\s*([^<]+?)\s*<', t)
            _team_pages[tid] = (html.unescape(name.group(1)) if name else "", html.unescape(tag.group(1)) if tag else "")
        name, tag = _team_pages[tid]
        if name:
            names.setdefault(tag or name, name)  # short names (T1, MIBR) have no separate tag
    return names


def load_val(db: sqlite3.Connection) -> None:
    for order, (eid, (slug, kind)) in enumerate(VAL_EVENTS.items()):
        full = vlr_team_names(eid, slug)
        rows = vlr_event(eid, slug)
        for r in rows:
            if r["team"]:
                r["team"] = full.get(r["team"], r["team"])
        for r in rows:
            maps, rounds = num(r["Maps"]), num(r["Rnd"])
            if not maps or not rounds:
                continue
            clutch = r["CL"].split("/")[0].strip() if r["CL"] else None
            db.execute("INSERT OR REPLACE INTO val_event_players VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                       (eid, kind, order, r["id"], r["name"], r["team"] or None, maps, rounds, num(r["ACS"]),
                        num(r["ADR"]), num(r["HS%"]), num(clutch), num(r["KMAX"]), num(r["K"]), num(r["D"]),
                        num(r["A"]), num(r["FK"])))
        missing = sorted({r["team"] for r in rows if r["team"] and r["team"] not in full.values()})
        print(f"  {slug}: {len(rows)} players" + (f" (no full name for {missing})" if missing else ""))
    db.commit()


# ---------------------------------------------------------------- stats -> cards

SCHEMA = """
DROP TABLE IF EXISTS lol_player_games; DROP TABLE IF EXISTS lol_team_games;
DROP TABLE IF EXISTS val_players; DROP TABLE IF EXISTS val_event_players;
CREATE TABLE lol_player_games (game_id TEXT, link TEXT, team TEXT, event TEXT, start TEXT, champion TEXT,
  kills REAL, deaths REAL, assists REAL, cs REAL, gold REAL, damage REAL, vision REAL, minutes REAL,
  PRIMARY KEY (game_id, link));
CREATE TABLE lol_team_games (game_id TEXT, team TEXT, event TEXT, start TEXT, won INTEGER,
  dragons REAL, barons REAL, towers REAL, minutes REAL, PRIMARY KEY (game_id, team));
CREATE TABLE val_event_players (event_id INTEGER, kind TEXT, ord INTEGER, id TEXT, name TEXT, team TEXT,
  maps REAL, rounds REAL, acs REAL, adr REAL, hs REAL, clutches REAL, kmax REAL,
  kills REAL, deaths REAL, assists REAL, first_kills REAL, PRIMARY KEY (event_id, id));
"""

# Each query returns (id, name, team, value). {where} narrows to some events, {min} is the sample floor.
LOL_PLAYER = """
WITH latest AS (SELECT link, team, ROW_NUMBER() OVER (PARTITION BY link ORDER BY start DESC) rn
                FROM lol_player_games WHERE {where})
SELECT p.link, p.link, l.team, {expr} AS value
FROM lol_player_games p JOIN latest l ON l.link = p.link AND l.rn = 1
WHERE {where}
GROUP BY p.link HAVING COUNT(*) >= {min} AND value > 0
"""
LOL_TEAM = """
SELECT team, team, NULL, {expr} AS value FROM lol_team_games WHERE {where}
GROUP BY team HAVING COUNT(*) >= {min} AND value > 0
"""
VAL_PLAYER = """
WITH latest AS (SELECT id, name, team, ROW_NUMBER() OVER (PARTITION BY id ORDER BY ord DESC) rn
                FROM val_event_players WHERE {where})
SELECT v.id, l.name, l.team, {expr} AS value
FROM val_event_players v JOIN latest l ON l.id = v.id AND l.rn = 1
WHERE {where}
GROUP BY v.id HAVING SUM(v.maps) >= {min} AND value > 0
"""
SEASON_VAL = ("1=1", VAL_MIN_MAPS)
SEASON_LOL = ("1=1", LOL_MIN_GAMES)

# stat id -> (query, value expression, (where, minimum sample))
SQL = {
    # VALORANT, all 15 tier-1 events
    "val_kills_total": (VAL_PLAYER, "SUM(v.kills)", SEASON_VAL),
    "val_kills_per_map": (VAL_PLAYER, "SUM(v.kills) / SUM(v.maps)", SEASON_VAL),
    "val_assists_per_map": (VAL_PLAYER, "SUM(v.assists) / SUM(v.maps)", SEASON_VAL),
    "val_first_kills_per_map": (VAL_PLAYER, "SUM(v.first_kills) / SUM(v.maps)", SEASON_VAL),
    "val_kills_best_map": (VAL_PLAYER, "MAX(v.kmax)", SEASON_VAL),
    "val_kd": (VAL_PLAYER, "SUM(v.kills) / MAX(SUM(v.deaths), 1)", SEASON_VAL),
    "val_acs": (VAL_PLAYER, "SUM(v.acs * v.rounds) / SUM(v.rounds)", SEASON_VAL),
    "val_adr": (VAL_PLAYER, "SUM(v.adr * v.rounds) / SUM(CASE WHEN v.adr IS NULL THEN 0 ELSE v.rounds END)", SEASON_VAL),
    "val_hs": (VAL_PLAYER, "SUM(v.hs * v.rounds) / SUM(CASE WHEN v.hs IS NULL THEN 0 ELSE v.rounds END)", SEASON_VAL),
    "val_clutches": (VAL_PLAYER, "SUM(v.clutches)", SEASON_VAL),
    # VALORANT, international events only
    "val_champs_kills": (VAL_PLAYER, "SUM(v.kills)", ("kind = 'champions'", VAL_MIN_INTL_MAPS)),
    "val_champs_acs": (VAL_PLAYER, "SUM(v.acs * v.rounds) / SUM(v.rounds)", ("kind = 'champions'", VAL_MIN_INTL_MAPS)),
    "val_masters_kd": (VAL_PLAYER, "SUM(v.kills) / MAX(SUM(v.deaths), 1)", ("kind = 'masters'", VAL_MIN_INTL_MAPS)),
    "val_masters_best_map": (VAL_PLAYER, "MAX(v.kmax)", ("kind = 'masters'", VAL_MIN_INTL_MAPS)),
    # League of Legends, all tier-1 games
    "lol_kills_total": (LOL_PLAYER, "SUM(p.kills)", SEASON_LOL),
    "lol_kills_per_game": (LOL_PLAYER, "AVG(p.kills)", SEASON_LOL),
    "lol_assists_per_game": (LOL_PLAYER, "AVG(p.assists)", SEASON_LOL),
    "lol_kills_best_game": (LOL_PLAYER, "MAX(p.kills)", SEASON_LOL),
    "lol_kda": (LOL_PLAYER, "(SUM(p.kills) + SUM(p.assists)) / MAX(SUM(p.deaths), 1)", SEASON_LOL),
    "lol_champions": (LOL_PLAYER, "COUNT(DISTINCT p.champion)", SEASON_LOL),
    "lol_cs_min": (LOL_PLAYER, "SUM(p.cs) / SUM(p.minutes)", SEASON_LOL),
    "lol_dmg_min": (LOL_PLAYER, "SUM(p.damage) / SUM(p.minutes)", SEASON_LOL),
    "lol_vision": (LOL_PLAYER, "AVG(p.vision)", SEASON_LOL),
    "lol_team_winrate": (LOL_TEAM, "100.0 * SUM(won) / COUNT(*)", SEASON_LOL),
    "lol_team_dragons": (LOL_TEAM, "AVG(dragons)", SEASON_LOL),
    "lol_team_towers": (LOL_TEAM, "AVG(towers)", SEASON_LOL),
    # League of Legends, international events only
    "lol_worlds_kills": (LOL_PLAYER, "SUM(p.kills)", ("event = 'worlds'", LOL_MIN_INTL_GAMES)),
    "lol_worlds_kda": (LOL_PLAYER, "(SUM(p.kills) + SUM(p.assists)) / MAX(SUM(p.deaths), 1)", ("event = 'worlds'", LOL_MIN_INTL_GAMES)),
    "lol_msi_kills": (LOL_PLAYER, "SUM(p.kills)", ("event = 'msi'", LOL_MIN_INTL_GAMES)),
}


def display_name(link: str) -> str:
    """Leaguepedia links look like 'APA (Eain Stearns)': keep the handle."""
    return re.sub(r"\s*\(.*\)$", "", link).strip()


def cards_from(db: sqlite3.Connection) -> list[dict]:
    cards: list[dict] = []
    for s in STATS:
        base, expr, (where, floor) = SQL[s["id"]]
        rows = db.execute(base.format(expr=expr, where=where, min=floor)).fetchall()
        n = 0
        for rid, name, team, value in rows:
            if not name or value is None:
                continue
            value = round(value, s["decimals"])
            if value <= 0:
                continue
            name = display_name(name) if s["title"] == "LOL" else name  # also drops "LYON (2024 American Team)"
            slug = re.sub(r"[^a-z0-9]+", "-", str(rid).lower()).strip("-")
            c = {"id": f"p-{s['id']}-{slug}", "title": s["title"], "stat": s["id"], "kind": s["kind"],
                 "name": name, "value": int(value) if s["decimals"] == 0 else value}
            if team:
                c["team"] = display_name(team)
            if C9.search(team or (name if s["kind"] == "team" else "")):
                c["c9"] = True
            cards.append(c)
            n += 1
        print(f"  {s['id']:<24} {n:>4} cards")
    return cards


def main() -> None:
    global OFFLINE
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--offline", action="store_true", help="only use pages already cached in pipeline/raw")
    OFFLINE = ap.parse_args().offline

    db = sqlite3.connect(DB)
    db.executescript(SCHEMA)
    load_lol(db)
    load_val(db)
    cards = cards_from(db)
    meta = {"source": "public", "generated": date.today().isoformat(),
            "note": f"Real {YEAR} tier-1 pro stats. LoL: Leaguepedia (CC BY-SA 3.0). VALORANT: vlr.gg, VCT {YEAR}."}
    write_deck(OUT, meta, STATS, cards)
    print(f"Wrote {len(cards)} cards to {OUT}")


if __name__ == "__main__":
    main()
