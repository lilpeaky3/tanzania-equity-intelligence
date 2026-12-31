"use client";

import { useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { formatPercent, formatTsh } from "../../lib/display";
import styles from "./treasury-calculator.module.css";

type BondResult = {
  remaining_coupon_count: number;
  coupon_per_payment: string;
  total_remaining_coupons: string;
  accrued_interest_per_100: string;
  clean_price_per_100: string;
  purchase_cost: string;
  nominal_yield: string;
  effective_annual_yield: string;
  cash_flows: { payment_date: string; amount: string }[];
};

type BillResult = {
  purchase_cost: string;
  gross_gain: string;
  withholding_tax: string;
  net_gain: string;
  gross_annual_yield: string;
  net_annual_yield: string;
};

type Reply<T> = { methodology_version: string; result: T };
type State<T> =
  | { status: "idle" | "loading" }
  | { status: "error"; message: string }
  | { status: "done"; reply: Reply<T> };

const tsh = (value: string) => formatTsh(Number(value), 2);
const percent = (fraction: string) => formatPercent(Number(fraction) * 100);
const toFraction = (value: string) => (Number(value) / 100).toFixed(8);
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const showDate = (value: string) =>
  new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

function useCalculation<T>(kind: "bond" | "bill") {
  const [state, setState] = useState<State<T>>({ status: "idle" });

  async function run(body: object) {
    setState({ status: "loading" });
    try {
      const response = await fetch(`/api/treasury/${kind}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json();
      if (response.ok) {
        setState({ status: "done", reply: payload as Reply<T> });
      } else if (response.status === 422) {
        const message =
          typeof payload.detail === "string"
            ? payload.detail
            : "Please check the values you entered.";
        setState({ status: "error", message });
      } else {
        setState({ status: "error", message: "The calculator is not available right now." });
      }
    } catch {
      setState({ status: "error", message: "Could not connect. Please try again." });
    }
  }

  return { state, run, reset: () => setState({ status: "idle" }) };
}

function Field({ label, ...input }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={styles.field}>
      {label}
      <input required {...input} />
    </label>
  );
}

function Metric({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className={styles.metric}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function BondForm() {
  const { state, run, reset } = useCalculation<BondResult>("bond");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run({
      settlement_date: text(form, "settlement"),
      maturity_date: text(form, "maturity"),
      annual_coupon_rate: toFraction(text(form, "coupon")),
      coupon_day: Number(text(form, "couponDay")),
      face_value: text(form, "face"),
      price_per_100: text(form, "price"),
      price_type: text(form, "priceType"),
    });
  }

  const result = state.status === "done" ? state.reply.result : null;

  return (
    <section className={styles.card}>
      <h2>Treasury bond</h2>
      <p className={styles.help}>
        Enter the terms from the Bank of Tanzania notice. Example values are filled in.
      </p>
      <form onSubmit={submit} onChange={reset}>
        <div className={styles.grid}>
          <Field label="Settlement date" name="settlement" type="date" defaultValue="2026-10-16" />
          <Field label="Maturity date" name="maturity" type="date" defaultValue="2051-10-16" />
          <Field label="Coupon rate (% a year)" name="coupon" type="number" min="0" max="99" step="any" defaultValue="12.75" />
          <Field label="Coupon day of month" name="couponDay" type="number" min="1" max="31" step="1" defaultValue="16" />
          <Field label="Face value (TSh)" name="face" type="number" min="1" step="any" defaultValue="1000000" />
          <Field label="Price per 100" name="price" type="number" min="0.0001" step="any" defaultValue="100" />
          <label className={styles.field}>
            Price type
            <select name="priceType" defaultValue="dirty">
              <option value="dirty">Includes accrued interest</option>
              <option value="clean">Excludes accrued interest</option>
            </select>
          </label>
        </div>
        <button type="submit" disabled={state.status === "loading"}>
          {state.status === "loading" ? "Calculating…" : "Calculate bond"}
        </button>
      </form>

      <div aria-live="polite">
        {state.status === "error" && <p className={styles.error}>{state.message}</p>}
        {result && state.status === "done" && (
          <>
            <dl className={styles.grid}>
              <Metric label="You pay" value={tsh(result.purchase_cost)} />
              <Metric label="Each coupon" value={tsh(result.coupon_per_payment)} />
              <Metric label="Coupons left" value={result.remaining_coupon_count} />
              <Metric label="Total coupons" value={tsh(result.total_remaining_coupons)} />
              <Metric label="Accrued interest per 100" value={Number(result.accrued_interest_per_100).toFixed(4)} />
              <Metric label="Price without accrued interest" value={Number(result.clean_price_per_100).toFixed(4)} />
              <Metric label="Yield, twice-yearly" value={percent(result.nominal_yield)} />
              <Metric label="Yield, annual effective" value={percent(result.effective_annual_yield)} />
            </dl>
            <details>
              <summary>Payment schedule ({result.cash_flows.length} payments)</summary>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Payment date</th>
                    <th scope="col">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {result.cash_flows.map((payment) => (
                    <tr key={payment.payment_date}>
                      <td>{showDate(payment.payment_date)}</td>
                      <td>{tsh(payment.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
            <p className={styles.help}>
              Calculated by TEI, method {state.reply.methodology_version}. Coupons are assumed
              equal, and dates are not moved for weekends or holidays. Check the notice for tax.
              For education, not investment advice.
            </p>
          </>
        )}
      </div>
    </section>
  );
}

function BillForm() {
  const { state, run, reset } = useCalculation<BillResult>("bill");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run({
      face_value: text(form, "face"),
      price_per_100: text(form, "price"),
      days_to_maturity: Number(text(form, "days")),
      withholding_tax_rate: toFraction(text(form, "tax")),
    });
  }

  const result = state.status === "done" ? state.reply.result : null;

  return (
    <section className={styles.card}>
      <h2>Treasury bill</h2>
      <form onSubmit={submit} onChange={reset}>
        <div className={styles.grid}>
          <Field label="Face value (TSh)" name="face" type="number" min="1" step="any" defaultValue="1000000" />
          <Field label="Price per 100" name="price" type="number" min="0.0001" max="100" step="any" defaultValue="94" />
          <label className={styles.field}>
            Term
            <select name="days" defaultValue="364">
              {[35, 91, 182, 364].map((days) => (
                <option key={days} value={days}>{days} days</option>
              ))}
            </select>
          </label>
          <Field label="Withholding tax (%)" name="tax" type="number" min="0" max="99" step="any" defaultValue="10" />
        </div>
        <button type="submit" disabled={state.status === "loading"}>
          {state.status === "loading" ? "Calculating…" : "Calculate bill"}
        </button>
      </form>

      <div aria-live="polite">
        {state.status === "error" && <p className={styles.error}>{state.message}</p>}
        {result && state.status === "done" && (
          <>
            <dl className={styles.grid}>
              <Metric label="You pay" value={tsh(result.purchase_cost)} />
              <Metric label="Gain before tax" value={tsh(result.gross_gain)} />
              <Metric label="Withholding tax" value={tsh(result.withholding_tax)} />
              <Metric label="Gain after tax" value={tsh(result.net_gain)} />
              <Metric label="Yield before tax" value={percent(result.gross_annual_yield)} />
              <Metric label="Yield after tax" value={percent(result.net_annual_yield)} />
            </dl>
            <p className={styles.help}>
              Calculated by TEI, method {state.reply.methodology_version}, on a 365-day year.
              For education, not investment advice.
            </p>
          </>
        )}
      </div>
    </section>
  );
}

export function TreasuryCalculator() {
  return (
    <div className={styles.stack}>
      <BondForm />
      <BillForm />
    </div>
  );
}
