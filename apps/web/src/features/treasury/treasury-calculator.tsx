"use client";

import { useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { useLanguage, useText } from "../../lib/i18n";
import { formatPercent, formatTsh } from "../../lib/display";
import auctions from "./bot-auctions.json";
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
const showDate = (value: string, locale: string) =>
  new Date(`${value}T00:00:00Z`).toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

function useCalculation<T>(kind: "bond" | "bill") {
  const t = useText();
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
            : t("Please check the values you entered.", "Tafadhali kagua takwimu ulizoingiza.");
        setState({ status: "error", message });
      } else {
        setState({ status: "error", message: t("The calculator is not available right now.", "Kikokotoo hakipatikani kwa sasa.") });
      }
    } catch {
      setState({ status: "error", message: t("Could not connect. Please try again.", "Imeshindikana kuunganisha. Tafadhali jaribu tena.") });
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

/** Ready-made real auctions, or the person's own figures. */
function Example({ value, onChange, options }: { value: number; onChange: (index: number) => void; options: string[] }) {
  const t = useText();
  return (
    <label className={styles.field}>
      {t("Fill in from a real auction", "Jaza kutoka mnada halisi")}
      <select value={value} onChange={(event) => onChange(Number(event.target.value))}>
        <option value={-1}>{t("My own figures", "Takwimu zangu")}</option>
        {options.map((option, index) => <option key={option} value={index}>{option}</option>)}
      </select>
    </label>
  );
}

function Published({ published, tei, why }: { published: string; tei: string; why?: string }) {
  const t = useText();
  const gap = Math.abs(Number(published) - Number(tei));
  return (
    <p className={styles.published}>
      <strong>{t(`Bank of Tanzania published ${published}%.`, `Benki Kuu ya Tanzania ilitangaza ${published}%.`)}</strong>{" "}
      {gap < 0.00005
        ? t("TEI gives exactly the same yield.", "TEI inatoa mapato yale yale.")
        : `${t(`TEI gives ${tei}%, a difference of ${gap.toFixed(4)} points.`, `TEI inatoa ${tei}%, tofauti ya pointi ${gap.toFixed(4)}.`)} ${why ?? ""}`}
    </p>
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
  const t = useText();
  const locale = useLanguage() === "sw" ? "sw-TZ" : "en-GB";
  const { state, run, reset } = useCalculation<BondResult>("bond");
  const [picked, setPicked] = useState(-1);
  const [edited, setEdited] = useState(false);
  const auction = picked >= 0 ? auctions.bonds[picked] : null;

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
      <h2>{t("Treasury bond", "Hatifungani ya Serikali")}</h2>
      <p className={styles.help}>
        {t("Enter the terms from the Bank of Tanzania notice, or choose a real auction. Prices in published auction results leave out accrued interest, so set the price type to match.", "Ingiza masharti kutoka tangazo la Benki Kuu ya Tanzania, au chagua mnada halisi. Bei zinazotangazwa kwenye matokeo ya mnada hazina riba iliyolimbikizwa, hivyo chagua aina ya bei inayolingana.")}
      </p>
      <Example value={picked} onChange={(index) => { setPicked(index); setEdited(false); reset(); }}
        options={auctions.bonds.map((bond) => `${t("Bond", "Hati")} ${bond.number}, ${percent(bond.coupon)}, ${showDate(bond.auction, locale)}`)} />
      <form key={picked} onSubmit={submit} onChange={() => { setEdited(true); reset(); }}>
        <div className={styles.grid}>
          <Field label={t("Settlement date", "Tarehe ya malipo")} name="settlement" type="date" defaultValue={auction?.settlement ?? "2026-10-16"} />
          <Field label={t("Maturity date", "Tarehe ya kuiva")} name="maturity" type="date" defaultValue={auction?.maturity ?? "2051-10-16"} />
          <Field label={t("Coupon rate (% a year)", "Riba ya kuponi (% kwa mwaka)")} name="coupon" type="number" min="0" max="99" step="any" defaultValue={auction ? Number(auction.coupon) * 100 : "12.75"} />
          <Field label={t("Coupon day of month", "Siku ya mwezi ya kulipwa kuponi")} name="couponDay" type="number" min="1" max="31" step="1" defaultValue={auction ? Number(auction.maturity.slice(8)) : "16"} />
          <Field label={t("Face value (TSh)", "Thamani ya hati (TSh)")} name="face" type="number" min="1" step="any" defaultValue="1000000" />
          <Field label={t("Price per 100", "Bei kwa kila 100")} name="price" type="number" min="0.0001" step="any" defaultValue={auction?.price ?? "100"} />
          <label className={styles.field}>
            {t("Price type", "Aina ya bei")}
            <select name="priceType" defaultValue={auction ? "clean" : "dirty"}>
              <option value="dirty">{t("Includes accrued interest", "Pamoja na riba iliyolimbikizwa")}</option>
              <option value="clean">{t("Excludes accrued interest", "Bila riba iliyolimbikizwa")}</option>
            </select>
          </label>
        </div>
        <button type="submit" disabled={state.status === "loading"}>
          {state.status === "loading" ? t("Calculating…", "Inahesabu…") : t("Calculate bond", "Hesabu hatifungani")}
        </button>
      </form>

      <div aria-live="polite">
        {state.status === "error" && <p className={styles.error}>{state.message}</p>}
        {result && state.status === "done" && (
          <>
            <dl className={styles.grid}>
              <Metric label={t("You pay", "Unalipa")} value={tsh(result.purchase_cost)} />
              <Metric label={t("Each coupon", "Kila kuponi")} value={tsh(result.coupon_per_payment)} />
              <Metric label={t("Coupons left", "Kuponi zilizobaki")} value={result.remaining_coupon_count} />
              <Metric label={t("Total coupons", "Jumla ya kuponi")} value={tsh(result.total_remaining_coupons)} />
              <Metric label={t("Accrued interest per 100", "Riba iliyolimbikizwa kwa 100")} value={Number(result.accrued_interest_per_100).toFixed(4)} />
              <Metric label={t("Price without accrued interest", "Bei bila riba iliyolimbikizwa")} value={Number(result.clean_price_per_100).toFixed(4)} />
              <Metric label={t("Yield, twice-yearly", "Mapato, mara mbili kwa mwaka")} value={percent(result.nominal_yield)} />
              <Metric label={t("Yield, annual effective", "Mapato halisi ya mwaka")} value={percent(result.effective_annual_yield)} />
            </dl>
            {auction && !edited ? <Published published={auction.yield} tei={(Number(result.nominal_yield) * 100).toFixed(4)}
              why={t("The Bank averages the yields of many bids, so a small gap is expected.", "Benki huchukua wastani wa mapato ya maombi mengi, hivyo tofauti ndogo inatarajiwa.")} /> : null}
            <details>
              <summary>{t(`Payment schedule (${result.cash_flows.length} payments)`, `Ratiba ya malipo (malipo ${result.cash_flows.length})`)}</summary>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">{t("Payment date", "Tarehe ya malipo")}</th>
                    <th scope="col">{t("Amount", "Kiasi")}</th>
                  </tr>
                </thead>
                <tbody>
                  {result.cash_flows.map((payment) => (
                    <tr key={payment.payment_date}>
                      <td>{showDate(payment.payment_date, locale)}</td>
                      <td>{tsh(payment.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
            <p className={styles.help}>
              {t(
                `Calculated by TEI, method ${state.reply.methodology_version}. Coupons are assumed equal, and dates are not moved for weekends or holidays. Check the notice for tax. For education, not investment advice.`,
                `Imehesabiwa na TEI, mbinu ${state.reply.methodology_version}. Kuponi zinachukuliwa kuwa sawa, na tarehe hazisogezwi kwa sababu ya wikendi au sikukuu. Angalia tangazo kuhusu kodi. Kwa elimu, si ushauri wa uwekezaji.`,
              )}
            </p>
          </>
        )}
      </div>
    </section>
  );
}

function BillForm() {
  const t = useText();
  const { state, run, reset } = useCalculation<BillResult>("bill");
  const [picked, setPicked] = useState(-1);
  const [edited, setEdited] = useState(false);
  const auction = picked >= 0 ? auctions.bills[picked] : null;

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
      <h2>{t("Treasury bill", "Dhamana ya Serikali ya muda mfupi")}</h2>
      <Example value={picked} onChange={(index) => { setPicked(index); setEdited(false); reset(); }}
        options={auctions.bills.map((bill) => t(`Auction ${bill.number}, 21 October 2026, ${bill.days} days`, `Mnada ${bill.number}, 21 Oktoba 2026, siku ${bill.days}`))} />
      <form key={picked} onSubmit={submit} onChange={() => { setEdited(true); reset(); }}>
        <div className={styles.grid}>
          <Field label={t("Face value (TSh)", "Thamani ya hati (TSh)")} name="face" type="number" min="1" step="any" defaultValue="1000000" />
          <Field label={t("Price per 100", "Bei kwa kila 100")} name="price" type="number" min="0.0001" max="100" step="any" defaultValue={auction?.price ?? "94"} />
          <label className={styles.field}>
            {t("Term", "Muda")}
            <select name="days" defaultValue={auction?.days ?? 364}>
              {[35, 91, 182, 364].map((days) => (
                <option key={days} value={days}>{t(`${days} days`, `Siku ${days}`)}</option>
              ))}
            </select>
          </label>
          <Field label={t("Withholding tax (%)", "Kodi ya zuio (%)")} name="tax" type="number" min="0" max="99" step="any" defaultValue="10" />
        </div>
        <button type="submit" disabled={state.status === "loading"}>
          {state.status === "loading" ? t("Calculating…", "Inahesabu…") : t("Calculate bill", "Hesabu dhamana")}
        </button>
      </form>

      <div aria-live="polite">
        {state.status === "error" && <p className={styles.error}>{state.message}</p>}
        {result && state.status === "done" && (
          <>
            <dl className={styles.grid}>
              <Metric label={t("You pay", "Unalipa")} value={tsh(result.purchase_cost)} />
              <Metric label={t("Gain before tax", "Faida kabla ya kodi")} value={tsh(result.gross_gain)} />
              <Metric label={t("Withholding tax", "Kodi ya zuio")} value={tsh(result.withholding_tax)} />
              <Metric label={t("Gain after tax", "Faida baada ya kodi")} value={tsh(result.net_gain)} />
              <Metric label={t("Yield before tax", "Mapato kabla ya kodi")} value={percent(result.gross_annual_yield)} />
              <Metric label={t("Yield after tax", "Mapato baada ya kodi")} value={percent(result.net_annual_yield)} />
            </dl>
            {auction && !edited ? <Published published={auction.yield} tei={(Number(result.gross_annual_yield) * 100).toFixed(4)} /> : null}
            <p className={styles.help}>
              {t(
                `Calculated by TEI, method ${state.reply.methodology_version}, on a 365-day year. For education, not investment advice.`,
                `Imehesabiwa na TEI, mbinu ${state.reply.methodology_version}, kwa mwaka wa siku 365. Kwa elimu, si ushauri wa uwekezaji.`,
              )}
            </p>
          </>
        )}
      </div>
    </section>
  );
}

export function TreasuryCalculator() {
  const t = useText();
  return (
    <main className={styles.stack} lang={useLanguage()}>
      <h1>{t("Treasury calculator", "Kikokotoo cha dhamana za Serikali")}</h1>
      <BondForm />
      <BillForm />
      <p className={styles.help}>
        {t("Auction results come from the Bank of Tanzania, as reported by", "Matokeo ya mnada yanatoka Benki Kuu ya Tanzania, kama yalivyoripotiwa na")}{" "}
        {auctions.sources.map((source, index) => <span key={source.url}>{index ? ", " : ""}<a href={source.url} target="_blank" rel="noopener noreferrer">{source.name}</a></span>)}.
      </p>
    </main>
  );
}
