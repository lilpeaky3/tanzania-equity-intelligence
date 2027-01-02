"""What the market engine knows about each listed instrument.

Names, codes, shares in issue, coupons and maturities are public listing facts. Price levels
are rounded on purpose: they set the scale of the generated market and are not a copy of any
exchange price list. Company figures are rough per-share levels for the same reason.
"""
from __future__ import annotations

from datetime import date
from typing import NamedTuple


class Share(NamedTuple):
    code: str
    name: str
    sector: str          # shown to users
    segment: str | None  # exchange index group: IA, BI, CS, or None when cross-listed
    shares_m: float      # shares in issue, millions
    levels: tuple[float, float, float]  # rounded price at each of ANCHORS
    volatility: float    # own daily movement, before the market's
    beta: float
    trades: float        # chance that it trades in a session
    turnover_m: float    # typical value traded in a session it trades, TZS millions
    ticket: float        # typical size of one deal, TZS
    eps: float
    dps: float
    roe: float           # %
    debt_to_equity: float
    dividend_month: int  # 0 = none


#: Dates at which the generated price passes near a rounded level.
ANCHORS = (date(2025, 12, 1), date(2026, 3, 18), date(2026, 12, 24))

SHARES: tuple[Share, ...] = (
    Share("NMB", "NMB Bank", "Banking", "BI", 5000, (850, 1400, 1900), .013, 1.2, 1, 1250, 950e3, 150, 66, 30, .4, 5),
    Share("CRDB", "CRDB Bank", "Banking", "BI", 2611.8, (1500, 2900, 2900), .014, 1.3, 1, 2000, 720e3, 265, 90, 28, .7, 5),
    Share("TBL", "Tanzania Breweries", "Consumer", "IA", 295.1, (8500, 9500, 10100), .004, .25, .97, 170, 1100e3, 760, 529, 26, .05, 5),
    Share("VODA", "Vodacom Tanzania", "Telecom", "CS", 2240, (650, 800, 1450), .015, .9, 1, 330, 260e3, 48, 24, 13, .5, 8),
    Share("DSE", "Dar es Salaam Stock Exchange", "Financial services", "BI", 23.8, (6000, 6600, 6800), .014, .6, .97, 22, 480e3, 330, 190, 22, .05, 6),
    Share("DCB", "DCB Commercial Bank", "Banking", "BI", 191.6, (250, 740, 420), .027, .8, .99, 50, 170e3, 12, 0, 10, .6, 0),
    Share("EABL", "East African Breweries", "Consumer", None, 790.8, (3900, 5300, 5800), .009, .2, .12, 9, 2500e3, 250, 165, 35, .9, 10),
    Share("JHL", "Jubilee Holdings", "Financial services", None, 72.5, (6500, 8000, 8700), .008, .1, .03, 3, 1500e3, 1300, 250, 11, .05, 6),
    Share("KA", "Kenya Airways", "Services", None, 5681.6, (75, 110, 110), .02, .2, .05, .6, 300e3, -6, 0, -9, 6, 0),
    Share("KCB", "KCB Group", "Banking", None, 2970.3, (1250, 1800, 1950), .010, .4, .7, 14, 1800e3, 400, 70, 22, .5, 6),
    Share("MBP", "Maendeleo Bank", "Banking", "BI", 30, (1050, 2600, 2050), .026, .5, .97, 14, 200e3, 190, 35, 17, .3, 6),
    Share("NICO", "National Investments Company", "Financial services", "BI", 61.6, (2700, 3700, 3450), .017, .7, .99, 55, 430e3, 420, 100, 16, .02, 7),
    Share("NMG", "Nation Media Group", "Services", None, 188.5, (240, 315, 280), .022, .2, .25, 1.2, 200e3, -12, 0, -5, .05, 0),
    Share("PAL", "Precision Air", "Services", "CS", 160.5, (300, 560, 280), .034, .5, .97, 9, 110e3, -25, 0, -18, 5, 0),
    Share("SWIS", "Swissport Tanzania", "Services", "CS", 36, (1900, 2750, 2500), .022, .4, .97, 13, 420e3, 230, 160, 28, .1, 6),
    Share("TCCL", "Tanga Cement", "Industrial", "IA", 191, (2400, 3150, 4400), .014, .6, .98, 90, 520e3, 260, 60, 14, .35, 6),
    Share("TOL", "TOL Gases", "Industrial", "IA", 57.5, (850, 980, 1250), .022, .4, .97, 8, 160e3, 95, 30, 13, .5, 7),
    Share("TTP", "Tatepa", "Consumer", "IA", 95, (400, 690, 330), .030, .4, .95, 4.5, 110e3, 8, 0, 4, .3, 0),
    Share("SWALA", "Swala Oil and Gas", "Energy", "CS", 106.2, (450, 450, 450), 0, 0, 0, 0, 1e5, -4, 0, -12, 3, 0),
    Share("USL", "Uchumi Supermarkets", "Consumer", None, 365, (25, 25, 25), 0, 0, 0, 0, 1e5, -2, 0, -20, 4, 0),
    Share("MKCB", "Mwalimu Commercial Bank", "Banking", "BI", 23.6, (3200, 4800, 3700), .022, .5, .97, 16, 330e3, 420, 110, 14, .2, 6),
    Share("MCB", "Mkombozi Commercial Bank", "Banking", "BI", 309, (120, 360, 350), .025, .5, .98, 11, 180e3, 30, 9, 14, .2, 6),
    Share("YETU", "Yetu Microfinance Bank", "Banking", "BI", 12.1, (510, 510, 510), 0, 0, 0, 0, 1e5, -10, 0, -8, 1.2, 0),
    Share("MUCOBA", "Mucoba Bank", "Banking", "BI", 32.7, (430, 900, 370), .032, .4, .9, 3, 100e3, 25, 0, 7, .4, 0),
    Share("AFRIPRISE", "Afriprise Investment", "Financial services", "BI", 146, (560, 810, 700), .018, .7, 1, 62, 300e3, 60, 25, 18, .2, 6),
    Share("JATU", "JATU", "Consumer", "IA", 19.9, (265, 265, 150), .025, .1, .08, .1, 50e3, -5, 0, -14, .8, 0),
    Share("TCC", "Tanzania Cigarette Company", "Consumer", "IA", 100, (10500, 11500, 14400), .005, .25, .95, 95, 1200e3, 1150, 1050, 45, .1, 5),
    Share("TPCC", "Twiga Cement", "Industrial", "IA", 179.9, (5800, 7000, 5300), .012, .6, 1, 190, 800e3, 520, 390, 27, .02, 6),
)


class Fund(NamedTuple):
    code: str
    name: str
    listed: date
    units_m: float
    first: float
    latest: float
    volatility: float
    turnover_m: float
    ticket: float


FUNDS: tuple[Fund, ...] = (
    Fund("IEACLC-ETF", "iTrust East African Community Large Cap ETF", date(2026, 1, 28), 130, 1000, 1370, .008, 420, 1500e3),
    Fund("VERTEX-ETF", "Vertex International Securities ETF", date(2025, 10, 16), 68, 300, 335, .013, 25, 300e3),
    Fund("ZAN-TIMIZA-ETF", "Zan Timiza ETF", date(2026, 9, 28), 300, 100, 120, .008, 18, 250e3),
)


class Bond(NamedTuple):
    code: str
    name: str
    kind: str       # treasury, corporate, green, sukuk, infrastructure, subnational
    tenor: int
    coupon: float
    issued: date
    matures: date
    amount_bn: float
    currency: str
    frequency: int  # coupons a year
    spread: float   # percentage points over the Treasury curve
    trades: float
    face_m: float   # typical face value traded in a session it trades, millions


def _treasury(tenor: int, coupon: float, issued: date, trades: float, face_m: float) -> Bond:
    return Bond(f"TBOND-{tenor}Y-{coupon:.2f}", f"Treasury bond, {tenor}-year {coupon:.2f}%", "treasury", tenor, coupon,
                issued, issued.replace(year=issued.year + tenor), 400 + 12 * tenor, "TZS", 2, 0, trades, face_m)


BONDS: tuple[Bond, ...] = (
    _treasury(2, 9.50, date(2025, 9, 25), .15, 900),
    _treasury(5, 11.75, date(2025, 2, 20), .25, 60),
    _treasury(5, 9.18, date(2023, 5, 18), .15, 50),
    _treasury(7, 9.48, date(2022, 8, 25), .12, 80),
    _treasury(10, 11.44, date(2021, 7, 15), .25, 90),
    _treasury(10, 10.25, date(2023, 3, 16), .2, 90),
    _treasury(15, 13.50, date(2020, 8, 20), .4, 500),
    _treasury(15, 11.15, date(2022, 9, 22), .5, 800),
    _treasury(20, 15.49, date(2020, 3, 26), .85, 1500),
    _treasury(20, 12.10, date(2022, 6, 23), .8, 2200),
    _treasury(20, 15.25, date(2024, 5, 23), .5, 800),
    _treasury(25, 15.95, date(2021, 6, 24), .85, 1300),
    _treasury(25, 12.56, date(2022, 12, 22), .8, 1100),
    _treasury(25, 15.00, date(2024, 8, 22), .5, 500),
    _treasury(25, 13.25, date(2025, 10, 16), .55, 800),
    Bond("KIJANI-23/28", "CRDB Kijani green bond", "green", 5, 10.25, date(2023, 10, 23), date(2028, 10, 23), 171.8, "TZS", 2, .8, .4, 60),
    Bond("SAMIA-25/30.T1", "CRDB Samia infrastructure bond", "infrastructure", 5, 12.00, date(2025, 2, 10), date(2030, 2, 10), 323.1, "TZS", 4, 1.2, .8, 90),
    Bond("AZANIA-25/28", "Azania Bondi Yangu", "corporate", 3, 12.50, date(2025, 1, 17), date(2028, 1, 17), 63.3, "TZS", 4, 1.6, .3, 40),
    Bond("UWASA-24/34", "Tanga UWASA water green bond", "subnational", 10, 13.50, date(2024, 4, 22), date(2034, 4, 22), 53.1, "TZS", 2, 1.8, .15, 50),
    Bond("ZNZ-SUKUK-25/32", "Zanzibar Treasury sukuk", "sukuk", 7, 10.50, date(2025, 5, 15), date(2032, 5, 15), 164.6, "TZS", 2, .2, .2, 120),
    Bond("ABK-2025/30 TZS", "CRDB Al Barakah sukuk", "sukuk", 5, 12.00, date(2025, 10, 8), date(2030, 10, 8), 125.9, "TZS", 4, 1.0, .45, 50),
    Bond("ABK-2025/30 USD", "CRDB Al Barakah sukuk, US dollar", "sukuk", 5, 6.00, date(2025, 10, 8), date(2030, 10, 8), .0323, "USD", 4, -4.9, .05, .05),
    Bond("TCB-STAWI-25/30", "TCB Stawi bond", "corporate", 5, 13.50, date(2025, 11, 14), date(2030, 11, 14), 140.2, "TZS", 4, 1.9, .4, 60),
    Bond("NMB-2025/30.T2", "NMB Jamii bond, tranche 2", "corporate", 5, 12.00, date(2025, 11, 21), date(2030, 11, 21), 146.6, "TZS", 2, .9, .45, 70),
    Bond("FHF-2026/2030", "First Housing Makazi bond", "corporate", 4, 13.00, date(2026, 4, 2), date(2030, 4, 2), 28.2, "TZS", 4, 1.9, .2, 20),
    Bond("EFTA-2026/2031T1", "EFTA bond", "corporate", 5, 14.00, date(2026, 4, 13), date(2031, 4, 12), 33.0, "TZS", 2, 2.6, .2, 20),
    Bond("KCB-2026/29", "KCB Mapato sukuk", "sukuk", 3, 11.00, date(2026, 5, 28), date(2029, 5, 28), 30.2, "TZS", 4, .7, .2, 30),
    Bond("TMRC-26/31.T1", "TMRC Nyumba bond", "corporate", 5, 11.00, date(2026, 6, 12), date(2031, 6, 12), 30.2, "TZS", 2, .8, .2, 30),
    Bond("ITRUST-26/30", "iTrust bond", "corporate", 4, 13.00, date(2026, 6, 29), date(2030, 6, 29), 114.1, "TZS", 4, 1.9, .5, 50),
    Bond("I&M-2026/2031.T1", "I&M Hatua bond, tranche 1", "corporate", 5, 13.00, date(2026, 9, 21), date(2031, 9, 21), 100, "TZS", 4, 1.8, .45, 50),
)

#: Treasury yield by tenor, percent, rounded.
CURVE = {2: 8.3, 5: 10.9, 7: 11.0, 10: 11.0, 15: 10.8, 20: 10.5, 25: 10.8}

#: Rounded index level at the last anchor. It fixes each index's divisor.
INDEX_LEVELS = {"DSEI": 4530, "TSI": 10210, "IA": 5230, "BI": 22240, "CS": 4060}
INDEX_NAMES = {
    "DSEI": "All Share Index", "TSI": "Tanzania Share Index", "IA": "Industrial and Allied Index",
    "BI": "Banks, Finance and Investment Index", "CS": "Commercial Services Index",
}

#: Islamic holidays follow the moon, so these are expected dates: Eid al-Fitr (two days), Eid al-Hajj, Maulid.
ISLAMIC_HOLIDAYS = frozenset(date(*day) for day in (
    (2026, 3, 20), (2026, 3, 21), (2026, 5, 27), (2026, 8, 25),
    (2027, 3, 9), (2027, 3, 10), (2027, 5, 16), (2027, 8, 15),
    (2028, 2, 26), (2028, 2, 27), (2028, 5, 5), (2028, 8, 3),
    (2029, 2, 14), (2029, 2, 15), (2029, 4, 24), (2029, 7, 24),
    (2030, 2, 4), (2030, 2, 5), (2030, 4, 13), (2030, 7, 13),
))
