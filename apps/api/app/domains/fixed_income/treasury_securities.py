"""Tanzanian Treasury bond and Treasury bill calculations.

Terms follow Bank of Tanzania tender notices: semi-annual coupons, Actual/365
accrual, prices per 100 of face value, and 10% withholding tax on bill income.

Assumptions: coupons are equal (annual rate / payments per year), and payment
dates are not moved for weekends or public holidays.
"""
from calendar import monthrange
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum

from app.domains.quantitative_finance.cost_of_capital import (
    CalculationInputError,
    _finite_decimal,
)

METHOD_VERSION = "1.0.0"
_ZERO = Decimal("0")
_ONE = Decimal("1")
_HUNDRED = Decimal("100")
_DAYS_IN_YEAR = Decimal("365")
_MAX_YEARS = 50


class PriceType(StrEnum):
    CLEAN = "clean"
    DIRTY = "dirty"


@dataclass(frozen=True, slots=True)
class ScheduledPayment:
    payment_date: date
    amount: Decimal


@dataclass(frozen=True, slots=True)
class TreasuryBondResult:
    settlement_date: date
    maturity_date: date
    previous_coupon_date: date
    next_coupon_date: date
    remaining_coupon_count: int
    coupon_per_payment: Decimal
    total_remaining_coupons: Decimal
    accrued_days: int
    accrued_interest_per_100: Decimal
    clean_price_per_100: Decimal
    dirty_price_per_100: Decimal
    purchase_cost: Decimal
    nominal_yield: Decimal
    effective_annual_yield: Decimal
    cash_flows: tuple[ScheduledPayment, ...]
    method_version: str = METHOD_VERSION


@dataclass(frozen=True, slots=True)
class TreasuryBillResult:
    face_value: Decimal
    price_per_100: Decimal
    days_to_maturity: int
    purchase_cost: Decimal
    gross_gain: Decimal
    withholding_tax: Decimal
    net_gain: Decimal
    gross_annual_yield: Decimal
    net_annual_yield: Decimal
    method_version: str = METHOD_VERSION


def _check_date(name: str, value: date) -> None:
    if not isinstance(value, date) or isinstance(value, datetime):
        raise CalculationInputError(f"{name} must be a calendar date.")


def _positive(name: str, value: Decimal) -> Decimal:
    number = _finite_decimal(name, value)
    if number <= _ZERO:
        raise CalculationInputError(f"{name} must be positive.")
    return number


def _coupon_date(maturity: date, months_before: int, coupon_day: int) -> date:
    index = maturity.year * 12 + maturity.month - 1 - months_before
    year, month_index = divmod(index, 12)
    last_day = monthrange(year, month_index + 1)[1]
    return date(year, month_index + 1, min(coupon_day, last_day))


def _solve_nominal_yield(
    *,
    dirty_price: Decimal,
    coupon: Decimal,
    count: int,
    first_fraction: Decimal,
    payments_per_year: int,
) -> Decimal:
    def price_at(nominal: Decimal) -> Decimal:
        growth = _ONE + nominal / Decimal(payments_per_year)
        discount = growth ** -first_fraction
        total = _ZERO
        for index in range(count):
            principal = _HUNDRED if index == count - 1 else _ZERO
            total += (coupon + principal) * discount
            discount /= growth
        return total

    low, high = Decimal("-0.5"), Decimal("5")
    if not price_at(high) <= dirty_price <= price_at(low):
        raise CalculationInputError("No yield between -50% and 500% matches this price.")
    for _ in range(100):
        middle = (low + high) / Decimal("2")
        if price_at(middle) > dirty_price:
            low = middle
        else:
            high = middle
    return (low + high) / Decimal("2")


def analyze_treasury_bond(
    *,
    settlement_date: date,
    maturity_date: date,
    annual_coupon_rate: Decimal,
    face_value: Decimal,
    price_per_100: Decimal,
    price_type: PriceType = PriceType.DIRTY,
    coupon_day: int | None = None,
    payments_per_year: int = 2,
) -> TreasuryBondResult:
    """Build the payment schedule and price measures for a fixed-rate bond.

    coupon_day is the day of the month in the tender notice. It defaults to the
    maturity day, but some issues pay on a slightly different day.
    """
    _check_date("settlement_date", settlement_date)
    _check_date("maturity_date", maturity_date)
    if maturity_date <= settlement_date:
        raise CalculationInputError("maturity_date must be after settlement_date.")
    if maturity_date.year - settlement_date.year > _MAX_YEARS:
        raise CalculationInputError(f"Maturity cannot be more than {_MAX_YEARS} years away.")
    rate = _finite_decimal("annual_coupon_rate", annual_coupon_rate)
    if not _ZERO <= rate < _ONE:
        raise CalculationInputError(
            "annual_coupon_rate must be a decimal fraction, for example 0.1275."
        )
    face = _positive("face_value", face_value)
    price = _positive("price_per_100", price_per_100)
    if not isinstance(price_type, PriceType):
        raise CalculationInputError("price_type must be clean or dirty.")
    if (
        isinstance(payments_per_year, bool)
        or not isinstance(payments_per_year, int)
        or payments_per_year not in (1, 2, 4)
    ):
        raise CalculationInputError("payments_per_year must be 1, 2 or 4.")
    day = maturity_date.day if coupon_day is None else coupon_day
    if isinstance(day, bool) or not isinstance(day, int) or not 1 <= day <= 31:
        raise CalculationInputError("coupon_day must be a whole number from 1 to 31.")

    step = 12 // payments_per_year
    dates = [maturity_date]
    period = 1
    while True:
        previous = _coupon_date(maturity_date, period * step, day)
        if previous <= settlement_date:
            break
        dates.append(previous)
        period += 1
    dates.reverse()

    accrued_days = (settlement_date - previous).days
    accrued = _HUNDRED * rate * Decimal(accrued_days) / _DAYS_IN_YEAR
    if price_type is PriceType.CLEAN:
        clean, dirty = price, price + accrued
    else:
        clean, dirty = price - accrued, price
    if clean <= _ZERO:
        raise CalculationInputError("Price must be greater than accrued interest.")

    frequency = Decimal(payments_per_year)
    nominal = _solve_nominal_yield(
        dirty_price=dirty,
        coupon=_HUNDRED * rate / frequency,
        count=len(dates),
        first_fraction=(
            Decimal((dates[0] - settlement_date).days)
            / Decimal((dates[0] - previous).days)
        ),
        payments_per_year=payments_per_year,
    )
    coupon = face * rate / frequency
    return TreasuryBondResult(
        settlement_date=settlement_date,
        maturity_date=maturity_date,
        previous_coupon_date=previous,
        next_coupon_date=dates[0],
        remaining_coupon_count=len(dates),
        coupon_per_payment=coupon,
        total_remaining_coupons=coupon * Decimal(len(dates)),
        accrued_days=accrued_days,
        accrued_interest_per_100=accrued,
        clean_price_per_100=clean,
        dirty_price_per_100=dirty,
        purchase_cost=face * dirty / _HUNDRED,
        nominal_yield=nominal,
        effective_annual_yield=(_ONE + nominal / frequency) ** payments_per_year - _ONE,
        cash_flows=tuple(
            ScheduledPayment(item, coupon + (face if item == maturity_date else _ZERO))
            for item in dates
        ),
    )


def analyze_treasury_bill(
    *,
    face_value: Decimal,
    price_per_100: Decimal,
    days_to_maturity: int,
    withholding_tax_rate: Decimal = Decimal("0.10"),
) -> TreasuryBillResult:
    """Calculate cost, tax and simple annual yield (365-day basis) for a bill."""
    face = _positive("face_value", face_value)
    price = _positive("price_per_100", price_per_100)
    if price > _HUNDRED:
        raise CalculationInputError("A Treasury bill price cannot exceed 100.")
    if (
        isinstance(days_to_maturity, bool)
        or not isinstance(days_to_maturity, int)
        or not 1 <= days_to_maturity <= 366
    ):
        raise CalculationInputError("days_to_maturity must be a whole number from 1 to 366.")
    tax_rate = _finite_decimal("withholding_tax_rate", withholding_tax_rate)
    if not _ZERO <= tax_rate < _ONE:
        raise CalculationInputError("withholding_tax_rate must be from 0 to below 1.")

    cost = face * price / _HUNDRED
    gain = face - cost
    tax = gain * tax_rate
    annualise = _DAYS_IN_YEAR / Decimal(days_to_maturity)
    return TreasuryBillResult(
        face_value=face,
        price_per_100=price,
        days_to_maturity=days_to_maturity,
        purchase_cost=cost,
        gross_gain=gain,
        withholding_tax=tax,
        net_gain=gain - tax,
        gross_annual_yield=gain / cost * annualise,
        net_annual_yield=(gain - tax) / cost * annualise,
    )
