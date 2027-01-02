"""The one market feed every TEI page reads.

DSE comes first. As soon as the DSE source may be displayed and holds enough history, the feed
switches to it without any change to the website. Until then it serves the market engine. The two
are never mixed, and the feed always names its source.
"""
from __future__ import annotations

from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
import logging
import os

from app.domains.governance.evidence import SourceRightsStatus
from app.domains.market_engine import engine, reference

logger = logging.getLogger(__name__)

DSE = "DSE_OFFICIAL"
#: Returns, risk and trend figures need this many sessions before a source can take over.
MINIMUM_SESSIONS = 30
HISTORY_DAYS = 800


def _may_display(source, now: datetime) -> bool:
    return bool(source and source.rights_status is SourceRightsStatus.PERMITTED and "display" in source.permitted_uses
                and (source.rights_expires_at is None or source.rights_expires_at > now))


def _engine_rows(until: date) -> dict[str, list[dict]]:
    """What delivery would have stored. Used while the database has no engine days."""
    rows: dict[str, list[dict]] = defaultdict(list)
    domestic = {share.code for share in reference.SHARES if share.segment}
    for day in engine.generate(until):
        for b in (*day.shares, *day.funds):
            rows["bars"].append({"code": b.code, "trade_date": b.day, "open_price": b.open, "high_price": b.high, "low_price": b.low,
                                 "close_price": b.close, "volume": b.volume, "turnover": b.turnover, "deal_count": b.deals})
        rows["indices"] += [{"code": code, "trade_date": day.day, "close_level": level} for code, level in day.indices.items()]
        rows["summaries"].append({"trade_date": day.day, "total_market_cap": sum(day.caps.values()),
                                  "domestic_market_cap": sum(cap for code, cap in day.caps.items() if code in domestic),
                                  "equity_turnover": sum(b.turnover for b in day.shares), "equity_volume": sum(b.volume for b in day.shares),
                                  "equity_deal_count": sum(b.deals for b in day.shares)})
        rows["bonds"] += [{"code": t.code, "trade_date": t.day, "clean_price": t.price, "yield_percent": t.bond_yield,
                           "face_value": t.face_value, "turnover": t.turnover, "deal_count": t.deals} for t in day.bonds]
        rows["dividends"] += [{"code": d.code, "ex_date": d.ex_date, "cash_amount": d.amount} for d in day.dividends]
    return rows


def _number(value) -> int | float:
    number = float(value)
    return int(number) if number.is_integer() else round(number, 4)


def _by_code(rows: list[dict]) -> dict[str, dict[date, dict]]:
    found: dict[str, dict[date, dict]] = defaultdict(dict)
    for row in rows:
        found[row["code"]][row["trade_date"]] = row
    return found


def _bars(rows: dict[date, dict], days: list[date]) -> list[list[int | float]]:
    """One bar per session. A session without a trade keeps the last close and shows no volume."""
    bars: list[list[int | float]] = []
    for day in days:
        row = rows.get(day)
        if row:
            bars.append([_number(row[name]) for name in ("open_price", "high_price", "low_price", "close_price", "volume", "turnover", "deal_count")])
        else:
            bars.append([*[bars[-1][3]] * 4, 0, 0, 0])
    return bars


def _curve(trades: dict[str, dict[date, dict]], days: list[date]) -> list[list[float]]:
    """Treasury yield by tenor, weighted by face value over the latest sessions that traded it."""
    recent, points = set(days[-20:]), []
    for tenor in sorted({bond.tenor for bond in reference.BONDS if bond.kind == "treasury"}):
        rows = [row for bond in reference.BONDS if bond.kind == "treasury" and bond.tenor == tenor
                for day, row in trades.get(bond.code, {}).items() if day in recent]
        face = sum(float(row["face_value"]) for row in rows)
        if face:
            points.append([tenor, round(sum(float(row["yield_percent"]) * float(row["face_value"]) for row in rows) / face, 2)])
    return points


def build_feed(source_code: str, rows: dict[str, list[dict]]) -> dict:
    """Shapes one source's rows for the website. Prices are lists in date order to keep it small."""
    days = sorted({row["trade_date"] for row in rows["summaries"]} or {row["trade_date"] for row in rows["bars"]})
    at = {day: step for step, day in enumerate(days)}
    bars, indices, trades = (_by_code(rows[name]) for name in ("bars", "indices", "bonds"))
    summaries = {row["trade_date"]: row for row in rows["summaries"]}
    funds = {fund.code: fund for fund in reference.FUNDS}
    from_engine = source_code == engine.SOURCE_CODE

    def instrument(code: str, name: str, extra: dict) -> dict:
        first = min(day for day in bars[code] if day in at)
        return {"code": code, "name": name, **extra, "from": at[first], "bars": _bars(bars[code], days[at[first]:])}

    def listed(code: str) -> bool:
        return any(day in at for day in bars.get(code, {}))

    return {
        "source": source_code,
        "asOf": str(days[-1]),
        "dates": [str(day) for day in days],
        "shares": [instrument(s.code, s.name, {
            "sector": s.sector, "segment": s.segment, "sharesInIssue": round(s.shares_m * 1e6),
            # The exchange does not report these. With DSE data they come from approved issuer reports.
            "company": {"eps": s.eps, "dps": s.dps, "roePct": s.roe, "debtToEquity": s.debt_to_equity, "fairValue": engine.fair_value(s)} if from_engine else None,
        }) for s in reference.SHARES if listed(s.code)],
        "funds": [instrument(code, fund.name, {}) for code, fund in funds.items() if listed(code)],
        "indices": [{"code": code, "name": name, "levels": [_number(indices[code][day]["close_level"]) if day in indices[code] else None for day in days]}
                    for code, name in reference.INDEX_NAMES.items() if indices.get(code)],
        "market": [[_number(summaries[day][name]) for name in ("total_market_cap", "domestic_market_cap", "equity_turnover", "equity_volume", "equity_deal_count")]
                   if day in summaries else None for day in days],
        "bonds": [{"code": b.code, "name": b.name, "kind": b.kind, "tenor": b.tenor, "coupon": b.coupon, "currency": b.currency, "frequency": b.frequency,
                   "issued": str(b.issued), "matures": str(b.matures), "amountBn": b.amount_bn,
                   "trades": [[at[day], *(_number(row[name]) for name in ("clean_price", "yield_percent", "face_value", "turnover", "deal_count"))]
                              for day, row in sorted(trades.get(b.code, {}).items()) if day in at]} for b in reference.BONDS],
        "curve": _curve(trades, days),
        "dividends": [{"code": row["code"], "exDate": str(row["ex_date"]), "amount": _number(row["cash_amount"])}
                      for row in sorted(rows["dividends"], key=lambda row: (row["ex_date"], row["code"]), reverse=True)],
    }


def market_feed(store, now: datetime | None = None) -> dict:
    now = now or datetime.now(UTC)
    until = engine.latest_session(now)
    if store is not None:
        try:
            start = until - timedelta(HISTORY_DAYS)
            for code in (os.getenv("TEI_DSE_SOURCE_CODE", DSE), engine.SOURCE_CODE):
                source = store.source_by_code(code)
                if not _may_display(source, now):
                    continue
                rows = store.read_feed(source.id, start)
                found = {row["trade_date"] for row in rows["bars"]}
                if len(found) >= MINIMUM_SESSIONS and (code != engine.SOURCE_CODE or max(found) >= until):
                    return build_feed(code, rows)
        except Exception as exc:  # the engine needs no database, so the pages keep working
            logger.error("The market feed could not read the database (error_type=%s)", type(exc).__name__)
    logger.warning("The market feed is using engine days that are not stored yet (until=%s)", until)
    return build_feed(engine.SOURCE_CODE, _engine_rows(until))
