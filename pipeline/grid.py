#!/usr/bin/env python3
"""Small client for GRID's GraphQL APIs. Standard library only.

The API key is read from the GRID_API_KEY environment variable and is never written to disk.
Every response is cached under pipeline/raw/, so re-runs are free and never hit the daily rate limit twice.

Check the schema before trusting the queries below (GRID's docs could not be read while writing this):

    GRID_API_KEY=... python3 pipeline/grid.py titles       # title ids for VALORANT and LoL
    GRID_API_KEY=... python3 pipeline/grid.py introspect   # fields available in the Series State API
"""
from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

CENTRAL_DATA = "https://api-op.grid.gg/central-data/graphql"
SERIES_STATE = "https://api-op.grid.gg/live-data-feed/series-state/graphql"
RAW = Path(__file__).resolve().parent / "raw"

# GRID title ids. Confirm with `python3 pipeline/grid.py titles`.
TITLE_IDS = {"LOL": "3", "VAL": "6"}

SERIES_LIST_QUERY = """
query Series($after: Cursor, $filter: SeriesFilter) {
  allSeries(first: 50, after: $after, filter: $filter, orderBy: StartTimeScheduled, orderDirection: DESC) {
    pageInfo { hasNextPage endCursor }
    edges { node {
      id
      startTimeScheduled
      tournament { id name }
      teams { baseInfo { id name } }
    } }
  }
}
"""

# Full query first; if GRID rejects a field we fall back to the core one, which only asks for basics.
SERIES_STATE_QUERY = """
query State($id: ID!) {
  seriesState(id: $id) {
    id finished
    teams { id name won }
    games {
      id sequenceNumber finished
      map { name }
      segments { id teams { id won } }
      teams {
        id name won score
        objectives { type completionCount }
        players { id name kills deaths killAssistsGiven character { name } }
      }
    }
  }
}
"""
SERIES_STATE_CORE_QUERY = """
query State($id: ID!) {
  seriesState(id: $id) {
    id finished
    teams { id name won }
    games {
      id sequenceNumber finished
      teams {
        id name won score
        players { id name kills deaths killAssistsGiven character { name } }
      }
    }
  }
}
"""

INTROSPECT_QUERY = """
query Types {
  __schema { types { name kind fields { name type { name kind ofType { name kind } } } } }
}
"""


class GridError(RuntimeError):
    pass


def api_key() -> str:
    key = os.environ.get("GRID_API_KEY", "").strip()
    if not key:
        raise SystemExit("Set GRID_API_KEY to your GRID API key first (it is never saved).")
    return key


def post(url: str, query: str, variables: dict | None = None, retries: int = 5) -> dict:
    body = json.dumps({"query": query, "variables": variables or {}}).encode()
    req = urllib.request.Request(url, data=body, method="POST", headers={
        "content-type": "application/json",
        "x-api-key": api_key(),
        "user-agent": "updraft-pipeline/0.1",
    })
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=60) as res:
                data = json.load(res)
        except urllib.error.HTTPError as e:
            if e.code in (429, 502, 503, 504) and attempt < retries - 1:
                wait = int(e.headers.get("retry-after") or 2 ** (attempt + 2))
                print(f"  GRID said {e.code}; waiting {wait}s", file=sys.stderr)
                time.sleep(wait)
                continue
            raise GridError(f"HTTP {e.code} from {url}: {e.read()[:300]!r}") from e
        if data.get("errors"):
            raise GridError("; ".join(err.get("message", str(err)) for err in data["errors"]))
        return data["data"]
    raise GridError(f"gave up after {retries} tries: {url}")


def cached(path: Path, fetch) -> dict:
    if path.exists():
        return json.loads(path.read_text())
    data = fetch()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data))
    time.sleep(0.4)  # be gentle with the rate limit
    return data


def list_series(title: str, since: str, until: str) -> list[dict]:
    """All series for a title between two ISO dates (inclusive), newest first."""
    out: list[dict] = []
    after = None
    flt = {
        "titleId": TITLE_IDS[title],
        "types": ["ESPORTS"],
        "startTimeScheduled": {"gte": f"{since}T00:00:00Z", "lte": f"{until}T23:59:59Z"},
    }
    page = 0
    while True:
        data = cached(RAW / "series-list" / f"{title}-{since}-{until}-{page}.json",
                      lambda: post(CENTRAL_DATA, SERIES_LIST_QUERY, {"after": after, "filter": flt}))
        conn = data["allSeries"]
        out += [e["node"] for e in conn["edges"]]
        if not conn["pageInfo"]["hasNextPage"]:
            return out
        after = conn["pageInfo"]["endCursor"]
        page += 1


_core_only = False


def series_state(series_id: str) -> dict:
    """Final state of one series, using the full query when GRID supports it."""
    global _core_only

    def fetch() -> dict:
        global _core_only
        if not _core_only:
            try:
                return post(SERIES_STATE, SERIES_STATE_QUERY, {"id": series_id})
            except GridError as e:
                if "Cannot query field" not in str(e) and "Unknown" not in str(e):
                    raise
                print(f"  full query rejected ({e}); using the core query", file=sys.stderr)
                _core_only = True
        return post(SERIES_STATE, SERIES_STATE_CORE_QUERY, {"id": series_id})

    return cached(RAW / "series-state" / f"{series_id}.json", fetch)


def main(argv: list[str]) -> None:
    cmd = argv[1] if len(argv) > 1 else ""
    if cmd == "titles":
        print(json.dumps(post(CENTRAL_DATA, "query { titles { id name nameShortened } }"), indent=1))
    elif cmd == "introspect":
        types = post(SERIES_STATE, INTROSPECT_QUERY)["__schema"]["types"]
        wanted = {"SeriesState", "GameState", "GameTeamState", "GamePlayerState", "SegmentState",
                  "SegmentTeamState", "ObjectiveState", "TeamState"}
        for t in types:
            if t["fields"] and (t["name"] in wanted or t["name"].startswith(("GameTeam", "GamePlayer", "Segment"))):
                names = ", ".join(f["name"] for f in t["fields"])
                print(f"{t['name']}: {names}\n")
    else:
        print(__doc__)


if __name__ == "__main__":
    main(sys.argv)
