import Link from "next/link";
import auctions from "../treasury/bot-auctions.json";
import styles from "../evidence/evidence.module.css";
import { DseFileCheck } from "./dse-file-check";

type State = "real" | "yours" | "modelled";
const STATES: Record<State, { label: string; look: string }> = {
  real: { label: "Real", look: "proven" },
  yours: { label: "Yours", look: "proven" },
  modelled: { label: "Modelled", look: "partly" },
};

const figures = (engine: boolean): { name: string; state: State; from: string; next: string }[] => [
  engine
    ? { name: "Share, fund, bond and index prices", state: "modelled", from: "TEI market engine. It follows DSE’s trading rules and published price levels, and adds a session every evening.", next: "DSE prices, after a written agreement" }
    : { name: "Share, fund, bond and index prices", state: "real", from: "DSE, under a written agreement", next: "New prices every evening" },
  engine
    ? { name: "Company figures for listed shares", state: "modelled", from: "TEI market engine", next: "Approved company reports" }
    : { name: "Company figures for listed shares", state: "real", from: "Approved company reports", next: "More companies" },
  { name: "Treasury bond and bill auctions", state: "real", from: `${auctions.bonds.length + auctions.bills.length} published Bank of Tanzania results`, next: "New auctions as they are published" },
  { name: "Company reports", state: "real", from: "Reports you upload, used only after review", next: "More companies" },
  { name: "Your portfolios", state: "yours", from: "Transactions you enter, kept in your browser", next: "Nothing. They stay yours." },
];

const STEPS: { step: string; who: string; tei: string }[] = [
  { step: "Ask DSE for written permission", who: "TEI owner", tei: "Nothing changes. DSE prices stay blocked." },
  { step: "Check a file from DSE", who: "TEI owner", tei: "The check below shows which rows fit and what is wrong with the others. Nothing is uploaded." },
  { step: "Record the agreement", who: "Database owner", tei: "TEI stores its number, who approved it and the date it ends. Without all three, the database refuses DSE prices." },
  { step: "Import one day and compare it with the DSE daily report", who: "Data administrator", tei: "Bad rows are set aside with a reason. The same file cannot be loaded twice." },
  { step: "Connect the daily feed", who: "Database owner", tei: "New prices arrive each day. A changed price is recorded as a conflict and never overwrites the old one." },
  { step: "Switch to DSE", who: "Nobody", tei: "TEI does this itself once 30 DSE sessions are stored. Every page then reads DSE prices, and engine figures stop. The two are never mixed." },
];

export function DataSources({ engine }: { engine: boolean }) {
  return (
    <main className={styles.page}>
      <header>
        <h1>Data sources</h1>
        <p>Where each figure comes from today, and how DSE prices arrive.</p>
      </header>

      <section aria-labelledby="today">
        <h2 id="today">What TEI shows today</h2>
        <div className={styles.scroll} tabIndex={0} role="region" aria-label="Sources of each figure">
          <table className={`${styles.status} ${styles.stack}`}>
            <thead><tr><th scope="col">Figure</th><th scope="col">Today</th><th scope="col">Where it comes from</th><th scope="col">What comes next</th></tr></thead>
            <tbody>{figures(engine).map((row) => <tr key={row.name}><th scope="row">{row.name}</th><td><span className={styles.state} data-state={STATES[row.state].look}>{STATES[row.state].label}</span></td><td data-label="Source">{row.from}</td><td data-label="Next">{row.next}</td></tr>)}</tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="live">
        <h2 id="live">How DSE prices go live</h2>
        <p>TEI’s side of every step is built and rehearsed on a test database. The next move is step 1, a request to <a href="mailto:data@dse.co.tz">data@dse.co.tz</a>.</p>
        <div className={styles.scroll} tabIndex={0} role="region" aria-label="Steps to go live">
          <table className={`${styles.status} ${styles.stack}`}>
            <thead><tr><th scope="col">Step</th><th scope="col">Who</th><th scope="col">What TEI does</th></tr></thead>
            <tbody>{STEPS.map((row, index) => <tr key={row.step}><th scope="row">{index + 1}. {row.step}</th><td data-label="Who">{row.who}</td><td data-label="TEI">{row.tei}</td></tr>)}</tbody>
          </table>
        </div>
        <p className={styles.small}>When the agreement ends, DSE prices disappear from TEI that same moment. Imported prices are managed in the <Link href="/market-intelligence">Market Intelligence Centre</Link>.</p>
      </section>

      <DseFileCheck />
    </main>
  );
}
