"""Writes the market feed the website uses when it runs without the API (local work, tests, previews).

    PYTHONPATH=apps/api python scripts/market-snapshot.py 2026-12-31
"""
from datetime import date
import json
from pathlib import Path
import sys

from app.application.market_data.feed import _engine_rows, build_feed
from app.domains.market_engine.engine import SOURCE_CODE

TARGET = Path(__file__).parents[1] / "apps/web/src/data/market-snapshot.json"

if __name__ == "__main__":
    feed = build_feed(SOURCE_CODE, _engine_rows(date.fromisoformat(sys.argv[1])))
    TARGET.write_text(json.dumps(feed, separators=(",", ":")) + "\n", "utf-8")
    print(f"{TARGET.name}: {len(feed['dates'])} sessions to {feed['asOf']}")
