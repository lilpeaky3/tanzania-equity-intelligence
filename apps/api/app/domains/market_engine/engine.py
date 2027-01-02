"""TEI market engine: a full exchange day for every listed share, fund and bond.

It follows the exchange's published rules. Daily limits are 15%, 5% or 2% by company size, prices
move in steps of TZS 5 or 10, the close is the day's volume-weighted average and stays put when
fewer than 100 shares trade, and there is no session on a weekend or public holiday.

The same date always gives the same figures, and a new day never changes an old one. Nothing
here is exchange data. Every record says so through its source, TEI_MARKET_ENGINE.
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta
from functools import lru_cache
import math
from random import Random
from typing import Iterator, NamedTuple
from zoneinfo import ZoneInfo

from .reference import (
    ANCHORS, BONDS, CURVE, FUNDS, INDEX_LEVELS, ISLAMIC_HOLIDAYS, SHARES, Bond, Share,
)

SOURCE_CODE = "TEI_MARKET_ENGINE"
VERSION = "1.0.0"
START = ANCHORS[0]
#: Trading ends at 16:00 in Dar es Salaam. A day's figures exist from this time.
READY_AT = time(16, 30)
ZONE = ZoneInfo("Africa/Dar_es_Salaam")

_MARKET_VOLATILITY = 0.0065
_PULL = 0.006    # how strongly a price returns to its slow-moving level after the last anchor
_DRIFT = 0.0003


class Bar(NamedTuple):
    code: str
    day: date
    open: int
    high: int
    low: int
    close: int
    volume: int
    turnover: int
    deals: int


class BondTrade(NamedTuple):
    code: str
    day: date
    price: float     # clean, percent of face value
    bond_yield: float
    face_value: int
    turnover: int
    deals: int


class Dividend(NamedTuple):
    code: str
    ex_date: date
    amount: float


class Session(NamedTuple):
    day: date
    shares: tuple[Bar, ...]
    funds: tuple[Bar, ...]
    bonds: tuple[BondTrade, ...]
    indices: dict[str, float]
    caps: dict[str, int]
    curve: dict[int, float]
    dividends: tuple[Dividend, ...]


# ---------- Calendar ----------

def _easter(year: int) -> date:
    a, b, c = year % 19, year // 100, year % 100
    d = (19 * a + b - b // 4 - (b - (b + 8) // 25 + 1) // 3 + 15) % 30
    e = (32 + 2 * (b % 4) + 2 * (c // 4) - d - c % 4) % 7
    f = d + e - 7 * ((a + 11 * d + 22 * e) // 451) + 114
    return date(year, f // 31, f % 31 + 1)


@lru_cache
def _holidays(year: int) -> frozenset[date]:
    easter = _easter(year)
    fixed = ((1, 1), (1, 12), (4, 7), (4, 26), (5, 1), (7, 7), (8, 8), (10, 14), (12, 9), (12, 25), (12, 26))
    return frozenset(date(year, month, day) for month, day in fixed) | {easter - timedelta(2), easter + timedelta(1)}


def is_session(day: date) -> bool:
    return day.weekday() < 5 and day not in _holidays(day.year) and day not in ISLAMIC_HOLIDAYS


def sessions(start: date, end: date) -> Iterator[date]:
    day = start
    while day <= end:
        if is_session(day):
            yield day
        day += timedelta(1)


def latest_session(now: datetime) -> date:
    """The last session whose trading has finished at `now`."""
    local = now.astimezone(ZONE)
    day = local.date() if local.time() >= READY_AT else local.date() - timedelta(1)
    while not is_session(day):
        day -= timedelta(1)
    return day


# ---------- Price rules ----------

def tick(price: float) -> int:
    return 5 if price < 1000 else 10


def daily_limit(market_cap: float, shares: float) -> float:
    if market_cap < 1e12:
        return 0.15
    return 0.05 if shares > 2e9 else 0.02


def _steps(price: float, rounding=round) -> int:
    step = tick(price)
    return max(step, int(rounding(price / step)) * step)


def bond_price(coupon: float, bond_yield: float, settle: date, matures: date, frequency: int) -> float:
    """Clean price per 100 of face value, with coupons counted back from maturity."""
    periods = (matures - settle).days / 365.25 * frequency
    whole = math.ceil(periods)
    elapsed = whole - periods
    rate, payment = bond_yield / 100 / frequency, coupon / frequency
    dirty = sum(payment / (1 + rate) ** (k - elapsed) for k in range(1, whole + 1)) + 100 / (1 + rate) ** (whole - elapsed)
    return dirty - payment * elapsed


# ---------- Random numbers ----------

def _random(*key) -> Random:
    """Its own stream for each instrument and day, so one never disturbs another."""
    return Random("|".join(("tei-market-1", *map(str, key))))


def _shock(random: Random) -> float:
    """Bell-shaped with the fat tails that daily returns have, and unit variance."""
    return random.gauss(0, 1) * (2.2 if random.random() < 0.08 else 0.83)


class _Market(NamedTuple):
    day: date
    move: float
    activity: float
    yield_shift: float


@lru_cache(maxsize=4)
def _market(end: date) -> tuple[_Market, ...]:
    rows = []
    heat, busy, shift = 1.0, 0.0, 1.5
    for day in sessions(START, end):
        random = _random("market", day)
        shock = _shock(random)
        move = _MARKET_VOLATILITY * (0.7 + 0.3 * heat) * shock
        heat = 0.9 * heat + 0.1 * min(3, abs(shock)) / 0.75
        busy = 0.8 * busy + 0.26 * random.gauss(0, 1)
        quiet = 0.55 if (day.month, day.day) >= (12, 20) or (day.month, day.day) <= (1, 3) else 1
        shift = 0.985 * shift + 0.055 * random.gauss(0, 1)
        rows.append(_Market(day, move, math.exp(busy) * quiet, shift))
    return tuple(rows)


def _levels(code: str, points: tuple[float, ...], dates: tuple[date, ...], volatility: float, beta: float,
            market: tuple[_Market, ...]) -> list[float]:
    """The value a share would have if it traded all day. It passes near each rounded level."""
    shocks = [beta * (row.move) + volatility * _shock(_random("level", code, row.day)) for row in market]
    days = [row.day for row in market]
    if volatility == 0:
        return [points[-1]] * len(days)
    # Land close to a level, not on it.
    targets = [math.log(level) + volatility * 2 * _random("anchor", code, at).gauss(0, 1) for level, at in zip(points, dates)]
    path: list[float] = []
    for (at, here), (until, there) in zip(zip(dates, targets), zip(dates[1:], targets[1:])):
        # Use the full calendar of the stretch, so a day's value never depends on how far we have got.
        stretch = [row for row in _market(until) if at <= row.day <= until]
        own = [beta * row.move + volatility * _shock(_random("level", code, row.day)) for row in stretch]
        total, run, count = sum(own[1:]), 0.0, max(1, len(own) - 1)
        for step, _ in enumerate(stretch):
            run += own[step] if step else 0.0
            if step or not path:
                path.append(here + run + (there - here - total) * step / count)
    path = path[:len(days)]
    slow = targets[-1]
    for step in range(len(path), len(days)):
        slow += _DRIFT
        path.append(path[-1] + _DRIFT + shocks[step] - _PULL * (path[-1] - slow))
    return [math.exp(value) for value in path]


def _bars(code: str, levels: list[float], market, units_m: float, volatility: float, trades: float, turnover_m: float,
          ticket: float, limit: float | None = None) -> list[Bar]:
    bars, previous = [], _steps(levels[0])
    for level, (day, _, activity, _) in zip(levels, market):
        random = _random("trade", code, day)
        if random.random() >= trades:
            bars.append(Bar(code, day, previous, previous, previous, previous, 0, 0, 0))
            continue
        cap = limit or daily_limit(previous * units_m * 1e6, units_m * 1e6)
        floor, ceiling = _steps(previous * (1 - cap), math.ceil), _steps(previous * (1 + cap), math.floor)
        keep = lambda price: min(max(price, min(floor, previous)), max(ceiling, previous))  # noqa: E731
        average = keep(level * (1 + 0.15 * volatility * random.gauss(0, 1)))
        move = abs(average / previous - 1)
        value = turnover_m * 1e6 * activity * math.exp(0.75 * random.gauss(0, 1)) * (1 + min(2, 12 * move))
        if random.random() < 0.006:
            value *= random.uniform(6, 20)  # a pre-arranged block
        volume = max(1, int(value / average))
        close = keep(_steps(average)) if volume >= 100 else previous
        first = keep(_steps(previous * (1 + 0.35 * volatility * random.gauss(0, 1))))
        reach = lambda: int(abs(random.gauss(0, 0.55)) * volatility * close / tick(close) + 0.5) * tick(close)  # noqa: E731
        high, low = keep(max(first, close) + reach()), keep(max(tick(close), min(first, close) - reach()))
        turnover = round(volume * min(max(average, low), high))
        # A busy day brings bigger orders more than it brings more of them.
        deals = min(volume, max(1, round(0.45 * turnover_m * 1e6 / ticket * (turnover / turnover_m / 1e6) ** 0.55 * math.exp(0.2 * random.gauss(0, 1)))))
        bars.append(Bar(code, day, first, max(high, first, close), min(low, first, close), close, volume, turnover, deals))
        previous = close
    return bars


def _bond_trades(bond: Bond, market) -> dict[date, BondTrade]:
    found = {}
    for day, _, activity, shift in market:
        random = _random("bond", bond.code, day)
        if not bond.issued < day < bond.matures - timedelta(30) or random.random() >= bond.trades:
            continue
        # Negotiated deals: most are near the curve and a few are far from it.
        noise = random.gauss(0, 0.12) if random.random() < 0.9 else random.gauss(0, 0.8)
        rate = max(1.0, curve_at((bond.matures - day).days / 365.25, shift) + bond.spread + noise)
        price = bond_price(bond.coupon, rate, day, bond.matures, bond.frequency)
        unit = 100_000 if bond.currency == "TZS" else 100
        face = max(1, round(bond.face_m * 1e6 * 1.4 * math.sqrt(activity) * math.exp(1.15 * random.gauss(0, 1)) / unit)) * unit
        found[day] = BondTrade(bond.code, day, round(price, 4), round(rate, 4), face, round(face * price / 100),
                               max(1, min(round(face / unit), int(random.expovariate(1 / 3)) + 1)))
    return found


def curve_at(years: float, shift: float = 0.0) -> float:
    tenors = sorted(CURVE)
    if years <= tenors[0]:
        return CURVE[tenors[0]] + shift
    for left, right in zip(tenors, tenors[1:]):
        if years <= right:
            part = (years - left) / (right - left)
            return CURVE[left] + part * (CURVE[right] - CURVE[left]) + shift
    return CURVE[tenors[-1]] + shift


def _dividends(share: Share, days: list[date]) -> list[Dividend]:
    if not share.dividend_month or not share.dps:
        return []
    found = []
    for year in range(START.year, days[-1].year + 1):
        random = _random("dividend", share.code, year)
        due = date(year, share.dividend_month, random.randint(5, 24))
        ex_date = next((day for day in sessions(due, due + timedelta(14))), None)
        growth = 1 if year <= ANCHORS[-1].year else random.uniform(0.97, 1.12)
        if ex_date and days[0] <= ex_date <= days[-1]:
            found.append(Dividend(share.code, ex_date, round(share.dps * growth, 1)))
    return found


@lru_cache(maxsize=4)
def _divisors() -> dict[str, float]:
    caps = {share.code: share.levels[-1] * share.shares_m * 1e6 for share in SHARES}
    return {index: sum(caps[code] for code in _members(index)) / level for index, level in INDEX_LEVELS.items()}


def _members(index: str) -> list[str]:
    return [share.code for share in SHARES
            if index == "DSEI" or (index == "TSI" and share.segment) or share.segment == index]


@lru_cache(maxsize=4)
def generate(end: date) -> tuple[Session, ...]:
    """Every session from START to `end`."""
    if end < START:
        return ()
    market = _market(end)
    days = [row.day for row in market]
    bars = {share.code: _bars(share.code, _levels(share.code, share.levels, ANCHORS, share.volatility, share.beta, market), market,
                              share.shares_m, share.volatility, share.trades, share.turnover_m, share.ticket) for share in SHARES}
    funds = {}
    for fund in FUNDS:
        dates = (max(fund.listed, START), ANCHORS[-1])
        rows = tuple(row for row in market if row.day >= dates[0])
        if rows:
            levels = _levels(fund.code, (fund.first, fund.latest), dates, fund.volatility, 0.6, rows)
            funds.update({(fund.code, bar.day): bar for bar in _bars(fund.code, levels, rows, fund.units_m, fund.volatility, 0.98, fund.turnover_m, fund.ticket, 0.15)})
    bonds = [_bond_trades(bond, market) for bond in BONDS]
    dividends: dict[date, list[Dividend]] = {}
    for share in SHARES:
        for item in _dividends(share, days):
            dividends.setdefault(item.ex_date, []).append(item)
    shares_m = {share.code: share.shares_m for share in SHARES}
    result = []
    for step, row in enumerate(market):
        today = tuple(bars[share.code][step] for share in SHARES)
        caps = {bar.code: round(bar.close * shares_m[bar.code] * 1e6) for bar in today}
        result.append(Session(
            day=row.day, shares=today,
            funds=tuple(funds[fund.code, row.day] for fund in FUNDS if (fund.code, row.day) in funds),
            bonds=tuple(trades[row.day] for trades in bonds if row.day in trades),
            indices={index: round(sum(caps[code] for code in _members(index)) / _divisors()[index], 2) for index in INDEX_LEVELS},
            caps=caps, curve={tenor: round(curve_at(tenor, row.yield_shift), 4) for tenor in CURVE},
            dividends=tuple(dividends.get(row.day, ())),
        ))
    return tuple(result)


def fair_value(share: Share) -> float:
    """Half from the company's earnings and book value, half from its average price level."""
    required, growth = 0.16, 0.09
    roe = share.roe / 100
    book = abs(share.eps / roe) if roe else 0
    by_book = book * max(0.3, (roe - growth) / (required - growth))
    company = by_book if share.eps <= 0 else (by_book + share.eps * 13) / 2
    return round((company + sum(share.levels) / len(share.levels)) / 2, 2)
