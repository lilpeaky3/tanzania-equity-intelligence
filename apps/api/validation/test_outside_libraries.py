"""TEI's engines against widely used outside finance and statistics libraries.

Every input is random but seeded, so a failure can be repeated exactly. TEI uses
decimal arithmetic and its own solvers. The outside libraries share none of it.
"""
import random
from datetime import date, timedelta
from decimal import Decimal

import cvxpy as cp
import numpy as np
import numpy_financial as npf
import pyxirr
import QuantLib as ql
import statsmodels.api as sm
from scipy import stats

from app.domains.fixed_income import bond_pricing, risk_measures
from app.domains.fixed_income.day_count import DayCountConvention
from app.domains.fixed_income.treasury_securities import PriceType, analyze_treasury_bond
from app.domains.quantitative_finance import (
    academic_statistics,
    benchmark_performance,
    capital_budgeting,
    cost_of_capital,
    discounted_cash_flow,
    dividend_discount,
    money_weighted_returns,
    portfolio_covariance,
    portfolio_optimization,
    portfolio_risk,
)

CASES = 200


def d(value: float, places: int = 6) -> Decimal:
    return Decimal(f"{value:.{places}f}")


def qd(value: date) -> ql.Date:
    return ql.Date(value.day, value.month, value.year)


def test_npv_and_mirr_match_numpy_financial(check):
    rng = random.Random(1)
    for _ in range(CASES):
        flows = [d(-rng.uniform(100, 5000), 2)] + [d(rng.uniform(-200, 2500), 2) for _ in range(rng.randint(2, 15))]
        flows[-1] = abs(flows[-1]) + 1
        rate, reinvest = d(rng.uniform(0.01, 0.35)), d(rng.uniform(0.01, 0.3))
        values = [float(flow) for flow in flows]
        check.compare("Net present value", "numpy-financial",
                      capital_budgeting.calculate_npv(flows, discount_rate=rate).net_present_value,
                      npf.npv(float(rate), values), tolerance=1e-9)
        check.compare("Modified internal rate of return", "numpy-financial",
                      capital_budgeting.calculate_mirr(flows, finance_rate=rate, reinvestment_rate=reinvest).modified_internal_rate_of_return,
                      npf.mirr(values, float(rate), float(reinvest)), tolerance=1e-9)


def test_xirr_matches_pyxirr(check):
    rng = random.Random(2)
    for _ in range(CASES):
        day, dated = date(2015, 1, 1) + timedelta(days=rng.randint(0, 2000)), []
        for _ in range(rng.randint(1, 12)):
            dated.append((day, d(-rng.uniform(1000, 90000), 2)))
            day += timedelta(days=rng.randint(5, 200))
        paid = -sum(amount for _, amount in dated)
        dated.append((day + timedelta(days=200), (paid * d(rng.uniform(0.6, 2.5), 4)).quantize(Decimal("0.01"))))
        result = money_weighted_returns.calculate_money_weighted_return(
            [money_weighted_returns.DatedCashFlow(flow_date=when, amount=amount) for when, amount in dated])
        outside = pyxirr.xirr([when for when, _ in dated], [float(amount) for _, amount in dated])
        check.compare("Money-weighted return (XIRR)", "pyxirr", result.annualized_xirr, outside, tolerance=1e-7)


def test_bond_measures_match_quantlib(check):
    rng = random.Random(3)
    conventions = [(DayCountConvention.ACTUAL_365_FIXED, ql.Actual365Fixed()), (DayCountConvention.ACTUAL_360, ql.Actual360())]
    for case in range(CASES):
        ours, theirs = conventions[case % 2]
        settle = date(2024, 1, 1) + timedelta(days=rng.randint(0, 900))
        coupon, day, flows = d(rng.uniform(1, 9), 4), settle, []
        for _ in range(rng.randint(1, 50)):
            day += timedelta(days=rng.randint(170, 190))
            flows.append(bond_pricing.BondCashFlow(payment_date=day, amount=coupon))
        flows[-1] = bond_pricing.BondCashFlow(payment_date=day, amount=coupon + 100)
        rate = d(rng.uniform(0.02, 0.28))
        terms = dict(settlement_date=settle, cash_flows=flows, convention=ours)
        priced = bond_pricing.calculate_bond_price(annual_effective_yield=rate, **terms)
        solved = bond_pricing.solve_yield_to_maturity(dirty_price=priced.dirty_price, **terms)
        risk = risk_measures.calculate_bond_risk_measures(annual_effective_yield=rate, **terms)

        ql.Settings.instance().evaluationDate = qd(settle)
        leg = ql.Leg([ql.SimpleCashFlow(float(flow.amount), qd(flow.payment_date)) for flow in flows])
        interest = ql.InterestRate(float(rate), theirs, ql.Compounded, ql.Annual)
        when = (False, qd(settle), qd(settle))
        price = ql.CashFlows.npv(leg, interest, *when)
        check.compare("Bond price", "QuantLib", priced.dirty_price, price, tolerance=1e-9)
        check.compare("Bond yield to maturity", "QuantLib", solved.annual_effective_yield,
                      ql.CashFlows.yieldRate(leg, price, theirs, ql.Compounded, ql.Annual, *when, 1e-12, 500, 0.1), tolerance=1e-7)
        check.compare("Bond modified duration", "QuantLib", risk.modified_duration,
                      ql.CashFlows.duration(leg, interest, ql.Duration.Modified, *when), tolerance=1e-8)
        check.compare("Bond convexity", "QuantLib", risk.convexity, ql.CashFlows.convexity(leg, interest, *when), tolerance=1e-8)


def test_treasury_bond_yield_matches_quantlib(check):
    rng = random.Random(4)
    for _ in range(CASES):
        maturity = date(rng.randint(2028, 2051), rng.randint(1, 12), rng.randint(1, 28))
        settle = date(2026, 1, 1) + timedelta(days=rng.randint(0, 364))
        rate, price = d(rng.uniform(0.07, 0.17), 4), d(rng.uniform(80, 130), 4)
        ours = analyze_treasury_bond(settlement_date=settle, maturity_date=maturity, annual_coupon_rate=rate,
                                     face_value=Decimal(100), price_per_100=price, price_type=PriceType.DIRTY)
        ql.Settings.instance().evaluationDate = qd(settle)
        schedule = ql.Schedule(qd(ours.previous_coupon_date), qd(maturity), ql.Period(ql.Semiannual), ql.NullCalendar(),
                               ql.Unadjusted, ql.Unadjusted, ql.DateGeneration.Backward, False)
        counter = ql.ActualActual(ql.ActualActual.ISMA, schedule)
        bond = ql.FixedRateBond(0, 100.0, schedule, [float(rate)], counter)
        outside = ql.CashFlows.yieldRate(bond.cashflows(), float(price), counter, ql.Compounded, ql.Semiannual,
                                         False, qd(settle), qd(settle), 1e-12, 500, 0.1)
        check.compare("Treasury bond yield", "QuantLib", ours.nominal_yield, outside, tolerance=1e-8)


def test_company_valuation_matches_numpy_financial(check):
    rng = random.Random(5)
    for _ in range(CASES):
        flows = [d(rng.uniform(50, 900), 2) for _ in range(rng.randint(3, 10))]
        growth = d(rng.uniform(0, 0.06))
        rate = growth + d(rng.uniform(0.04, 0.2))
        debt, shares = d(rng.uniform(-300, 900), 2), d(rng.uniform(10, 400), 2)
        values, g, r = [float(flow) for flow in flows], float(growth), float(rate)
        # Terminal value is added to the final flow, then everything is discounted by the outside library.
        with_terminal = [0.0, *values[:-1], values[-1] + values[-1] * (1 + g) / (r - g)]
        firm = npf.npv(r, with_terminal)
        dcf = discounted_cash_flow.calculate_dcf(forecast_free_cash_flows=flows, wacc=rate, terminal_growth_rate=growth,
                                                 net_debt=debt, diluted_shares=shares)
        check.compare("Discounted cash flow, value per share", "numpy-financial", dcf.value_per_share,
                      (firm - float(debt)) / float(shares), tolerance=1e-9)
        ddm = dividend_discount.calculate_multistage_ddm(forecast_dividends_per_share=flows, cost_of_equity=rate, terminal_growth_rate=growth)
        check.compare("Dividend discount model", "numpy-financial", ddm.value_per_share, firm, tolerance=1e-9)


def test_regression_and_performance_match_statsmodels(check):
    rng = np.random.default_rng(6)
    for _ in range(CASES):
        size = int(rng.integers(12, 160))
        market = rng.normal(0.006, 0.04, size)
        asset = 0.001 + rng.uniform(-0.5, 2) * market + rng.normal(0, 0.03, size)
        x, y = [d(v, 8) for v in market], [d(v, 8) for v in asset]
        fx, fy = np.array([float(v) for v in x]), np.array([float(v) for v in y])
        fit = sm.OLS(fy, sm.add_constant(fx)).fit()
        ours = academic_statistics.calculate_simple_linear_regression(x, y)
        for name, left, right in [("slope", ours.slope, fit.params[1]), ("intercept", ours.intercept, fit.params[0]),
                                  ("R squared", ours.r_squared, fit.rsquared), ("standard error", ours.residual_standard_error, np.sqrt(fit.mse_resid))]:
            check.compare(f"Regression, {name}", "statsmodels", left, right, tolerance=1e-9)
        check.compare("Correlation", "SciPy", academic_statistics.calculate_pearson_correlation(x, y).correlation_coefficient,
                      stats.pearsonr(fx, fy).statistic, tolerance=1e-9)
        riskless = 0.003
        excess = sm.OLS(fy - riskless, sm.add_constant(fx - riskless)).fit()
        performance = benchmark_performance.calculate_benchmark_performance(
            asset_returns=y, benchmark_returns=x, risk_free_rate_per_period=Decimal("0.003"), periods_per_year=12)
        check.compare("Beta", "statsmodels", performance.beta, excess.params[1], tolerance=1e-9)
        check.compare("Jensen's alpha", "statsmodels", performance.jensen_alpha_per_period, excess.params[0], tolerance=1e-9)


def test_portfolio_models_match_numpy_and_cvxpy(check):
    rng = np.random.default_rng(7)
    for case in range(60):
        size = int(rng.integers(2, 7))
        names = [f"A{i}" for i in range(size)]
        sample = rng.normal(0, 0.05, (size, 80)) + rng.normal(0, 0.03, 80)
        matrix = [[d(v, 12) for v in row] for row in np.cov(sample)]
        for i in range(size):
            for j in range(i):
                matrix[i][j] = matrix[j][i]
        sigma = np.array([[float(v) for v in row] for row in matrix])
        means = {name: d(v) for name, v in zip(names, rng.uniform(0.02, 0.2, size))}
        mu = np.array([float(means[name]) for name in names])
        covariance = portfolio_covariance.covariance_matrix_from_values(names, matrix)
        weights = rng.dirichlet(np.ones(size))
        exact = [d(v) for v in weights[:-1]]
        exact.append(1 - sum(exact))
        w = np.array([float(v) for v in exact])
        risk = portfolio_risk.calculate_portfolio_risk(weights=dict(zip(names, exact)), expected_returns=means, covariance_matrix=covariance)
        check.compare("Portfolio volatility", "NumPy", risk.standard_deviation, np.sqrt(w @ sigma @ w), tolerance=1e-9)

        target = d(float(mu.min() + (mu.max() - mu.min()) * rng.uniform(0.2, 0.8)))
        ours = portfolio_optimization.calculate_minimum_variance_portfolio(expected_returns=means, covariance_matrix=covariance, target_return=target)
        choice = cp.Variable(size)
        # Scaled so the outside optimiser works with numbers near one.
        problem = cp.Problem(cp.Minimize(cp.quad_form(choice, cp.psd_wrap(sigma * 1000))), [cp.sum(choice) == 1, mu @ choice == float(target)])
        problem.solve(solver=cp.CLARABEL)
        check.compare("Efficient frontier, lowest risk", "CVXPY", ours.standard_deviation, np.sqrt(problem.value / 1000), tolerance=1e-7)


def test_cost_of_capital_matches_quantity_weighted_average(check):
    rng = random.Random(8)
    for _ in range(CASES):
        rf, beta, premium = d(rng.uniform(0.03, 0.15)), d(rng.uniform(-0.3, 2.2)), d(rng.uniform(0.03, 0.12))
        capm = cost_of_capital.calculate_capm_cost_of_equity(risk_free_rate=rf, beta=beta, equity_risk_premium=premium)
        check.compare("CAPM cost of equity", "NumPy", capm.cost_of_equity, np.dot([1, float(beta)], [float(rf), float(premium)]), tolerance=1e-12)
