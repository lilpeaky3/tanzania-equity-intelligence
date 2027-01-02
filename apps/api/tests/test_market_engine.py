"""The market engine must behave like the exchange it stands in for."""
from collections import defaultdict
from datetime import UTC, date, datetime
import math
import statistics

import pytest

from app.application.market_data.feed import build_feed, market_feed
from app.domains.market_engine import engine
from app.domains.market_engine.reference import BONDS, FUNDS, SHARES

END = date(2026, 12, 31)
DAYS = engine.generate(END)
SHARE = {share.code: share for share in SHARES}


def bars(code):
    return [next(bar for bar in day.shares if bar.code == code) for day in DAYS]


def weekly(value):
    weeks = defaultdict(float)
    for day in DAYS:
        weeks[day.day.isocalendar()[:2]] += value(day)
    return sorted(weeks.values())


def test_every_listed_instrument_is_there():
    assert len(SHARES) == 28 and len(FUNDS) == 3 and len(BONDS) == 30
    assert all([bar.code for bar in day.shares] == list(SHARE) for day in DAYS)
    assert {bar.code for day in DAYS for bar in day.funds} == {fund.code for fund in FUNDS}
    assert {trade.code for day in DAYS for trade in day.bonds} == {bond.code for bond in BONDS}


def test_a_new_day_never_changes_an_old_one():
    for shorter in (date(2026, 3, 2), date(2026, 9, 1)):
        part = engine.generate(shorter)
        assert part == DAYS[:len(part)]
    assert engine.generate(date(2027, 12, 31))[:len(DAYS)] == DAYS


def test_the_exchange_is_closed_on_weekends_and_public_holidays():
    traded = {day.day for day in DAYS}
    assert all(day.weekday() < 5 for day in traded)
    for closed in ((2026, 1, 12), (2026, 4, 3), (2026, 4, 6), (2026, 4, 7), (2026, 5, 1), (2026, 10, 14), (2026, 12, 9), (2026, 12, 25)):
        assert date(*closed) not in traded
    assert not engine.is_session(date(2027, 3, 26)) and not engine.is_session(date(2027, 3, 29))  # Easter 2027


@pytest.mark.parametrize("now,expected", [
    (datetime(2026, 12, 30, 13, 0, tzinfo=UTC), date(2026, 12, 29)),   # 16:00 in Dar es Salaam, still closing
    (datetime(2026, 12, 30, 15, 30, tzinfo=UTC), date(2026, 12, 30)),  # the evening run
    (datetime(2027, 1, 3, 9, 0, tzinfo=UTC), date(2026, 12, 31)),      # a Sunday after New Year
])
def test_a_day_appears_only_after_trading_ends(now, expected):
    assert engine.latest_session(now) == expected


@pytest.mark.parametrize("code", list(SHARE))
def test_prices_follow_the_exchange_rules(code):
    share, previous = SHARE[code], None
    for bar in bars(code):
        assert bar.low <= min(bar.open, bar.close) and bar.high >= max(bar.open, bar.close)
        assert all(price % (5 if price < 1000 else 10) == 0 for price in (bar.open, bar.close))
        if previous:
            limit = engine.daily_limit(previous * share.shares_m * 1e6, share.shares_m * 1e6)
            assert abs(bar.close - previous) <= previous * limit + 1e-6
            assert bar.high - previous <= previous * limit + 1e-6 and previous - bar.low <= previous * limit + 1e-6
            if bar.volume < 100:
                assert bar.close == previous
        if bar.volume:
            assert 1 <= bar.deals <= bar.volume
            assert bar.low - 0.5 <= bar.turnover / bar.volume <= bar.high + 0.5
        else:
            assert (bar.turnover, bar.deals) == (0, 0) and bar.open == bar.high == bar.low == bar.close
        previous = bar.close


def test_limits_depend_on_company_size():
    assert engine.daily_limit(9e11, 1e8) == 0.15
    assert engine.daily_limit(2e12, 3e9) == 0.05
    assert engine.daily_limit(2e12, 1e8) == 0.02


def test_the_market_has_the_size_and_rhythm_of_the_dse():
    """Ranges are wide on purpose. They hold the published 2026 figures, and the engine must fall inside."""
    last = DAYS[-1]
    assert 36e12 < sum(last.caps.values()) < 43e12
    equity, deals, bonds = weekly(lambda d: sum(b.turnover for b in d.shares) / 1e9), weekly(lambda d: sum(b.deals for b in d.shares)), weekly(lambda d: sum(b.turnover for b in d.bonds) / 1e9)
    assert 15 < statistics.median(equity) < 45 and equity[-1] > 50
    assert 8_000 < statistics.median(deals) < 25_000
    assert 50 < statistics.median(bonds) < 150
    levels = [day.indices["DSEI"] for day in DAYS]
    moves = [math.log(b / a) for a, b in zip(levels, levels[1:])]
    assert 0.06 < statistics.stdev(moves) * math.sqrt(247) < 0.2
    leaders = sorted(SHARE, key=lambda code: -sum(bar.turnover for bar in bars(code)))[:2]
    assert leaders == ["CRDB", "NMB"]
    for quiet in ("SWALA", "USL", "YETU"):  # suspended or dormant counters
        assert all(bar.volume == 0 for bar in bars(quiet))
    assert sum(bar.volume == 0 for bar in bars("JHL")) > 200


def test_indices_come_from_market_value():
    first, last = DAYS[0], DAYS[-1]
    assert last.indices["DSEI"] / first.indices["DSEI"] == pytest.approx(sum(last.caps.values()) / sum(first.caps.values()), rel=1e-4)


def test_bond_prices_follow_their_yields():
    settle = date(2026, 6, 1)
    assert engine.bond_price(12, 12, settle, date(2036, 6, 1), 2) == pytest.approx(100, abs=0.02)
    assert engine.bond_price(15, 11, settle, date(2046, 6, 1), 2) > 125
    assert engine.bond_price(9, 11, settle, date(2046, 6, 1), 2) < 90
    bonds = {bond.code: bond for bond in BONDS}
    for day in DAYS:
        for trade in day.bonds:
            bond = bonds[trade.code]
            assert bond.issued < day.day < bond.matures
            assert trade.turnover == pytest.approx(trade.face_value * trade.price / 100, rel=1e-3, abs=2)


def test_the_feed_names_its_source_and_lines_up():
    feed = market_feed(None, datetime(2026, 12, 31, 15, 30, tzinfo=UTC))
    assert (feed["source"], feed["asOf"], len(feed["dates"])) == ("TEI_MARKET_ENGINE", "2026-12-31", len(DAYS))
    for item in (*feed["shares"], *feed["funds"]):
        assert item["from"] + len(item["bars"]) == len(feed["dates"])
    assert [point[0] for point in feed["curve"]] == [2, 5, 7, 10, 15, 20, 25]


def test_a_share_that_did_not_trade_keeps_its_last_close():
    """DSE may send no row for such a share. The website still gets one bar for each session."""
    summary = {"total_market_cap": 1, "domestic_market_cap": 1, "equity_turnover": 1, "equity_volume": 1, "equity_deal_count": 1}
    rows = defaultdict(list, {
        "bars": [{"code": "NMB", "trade_date": date(2027, 1, 4), "open_price": 1900, "high_price": 1910, "low_price": 1900, "close_price": 1910, "volume": 10, "turnover": 19100, "deal_count": 1}],
        "summaries": [{"trade_date": date(2027, 1, day), **summary} for day in (4, 5)],
    })
    feed = build_feed("DSE_OFFICIAL", rows)
    assert feed["shares"][0]["bars"] == [[1900, 1910, 1900, 1910, 10, 19100, 1], [1910, 1910, 1910, 1910, 0, 0, 0]]
    assert feed["shares"][0]["company"] is None  # never fill real data with generated company figures
