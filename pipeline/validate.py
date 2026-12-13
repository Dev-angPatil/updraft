#!/usr/bin/env python3
"""Check a deck before it ships: python3 pipeline/validate.py [path/to/cards.json]"""
from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path

from deck_format import problems

path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "game/public/data/cards.json"
deck = json.loads(path.read_text(encoding="utf-8"))
bad = problems(deck)
counts = Counter(c["stat"] for c in deck["cards"])
print(f"{path}: {len(deck['cards'])} cards, source={deck['meta'].get('source')}")
for s in deck["stats"]:
    print(f"  {s['title']}  {s['id']:<22} {counts[s['id']]:>4}  “{s['label']}”")
if bad:
    print("\nProblems:\n  " + "\n  ".join(bad))
    sys.exit(1)
print("OK")
