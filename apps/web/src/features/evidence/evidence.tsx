import Link from "next/link";
import auctions from "../treasury/bot-auctions.json";
import validation from "./model-validation.json";
import styles from "./evidence.module.css";

type State = "proven" | "partly" | "missing";
const STATES: Record<State, string> = { proven: "Proven", partly: "Partly", missing: "Not yet" };

const checks = validation.models.reduce((sum, model) => sum + model.comparisons, 0);
const date = (value: string) => new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** How many decimal places agree. Computers hold about 15, so more is not claimed. */
const places = (difference: number) => (difference > 0 ? Math.min(15, Math.floor(-Math.log10(difference) + 1e-9)) : 15);

const readiness = (engine: boolean): { area: string; state: State; evidence: string; needed: string }[] => [
  { area: "Financial models", state: "partly", evidence: `${validation.models.length} measures agree with outside libraries in ${checks.toLocaleString("en-GB")} comparisons.`, needed: "A review signed by a qualified person, such as a finance lecturer." },
  { area: "Treasury bonds and bills", state: "proven", evidence: `Yields match ${auctions.bonds.length + auctions.bills.length} published Bank of Tanzania auction results.`, needed: "Add new auctions as they are published." },
  engine
    ? { area: "Share prices", state: "missing", evidence: "Prices come from the TEI market engine, which models DSE’s rules and published levels. They are not DSE quotes.", needed: "A written data agreement with the Dar es Salaam Stock Exchange." }
    : { area: "Share prices", state: "proven", evidence: "Prices come from DSE under a written agreement.", needed: "Renew the agreement before it ends." },
  { area: "Data rights", state: "partly", evidence: "Exchange data stays blocked without a named agreement, an approver and an end date. It stops when the agreement ends. The whole go-live is rehearsed on a test database. Every change is kept in a history that cannot be edited.", needed: "Use it with a real agreement." },
  { area: "Security", state: "partly", evidence: "Every change is scanned for code weaknesses and unsafe dependencies. Database rules and permissions are tested automatically.", needed: "An outside security test and a practised backup recovery." },
  { area: "User testing", state: "missing", evidence: "A five-task test with a standard usability score is ready to use.", needed: "Results from real people. Five or more is a useful start." },
  { area: "Commercial use", state: "missing", evidence: "TEI is a student research prototype.", needed: "A pilot customer, terms of use, a privacy notice and a support contact." },
];

export function Evidence({ engine }: { engine: boolean }) {
  return (
    <main className={styles.page}>
      <header>
        <h1>Evidence and readiness</h1>
        <p>What has been proven about TEI, how it was checked, and what is still missing.</p>
      </header>

      <section aria-labelledby="ready">
        <h2 id="ready">Where TEI stands</h2>
        <div className={styles.scroll} tabIndex={0} role="region" aria-label="Readiness table">
          <table className={styles.status}>
            <thead><tr><th scope="col">Area</th><th scope="col">Status</th><th scope="col">Evidence</th><th scope="col">Still needed</th></tr></thead>
            <tbody>{readiness(engine).map((row) => <tr key={row.area}><th scope="row">{row.area}</th><td><span className={styles.state} data-state={row.state}>{STATES[row.state]}</span></td><td>{row.evidence}</td><td>{row.needed}</td></tr>)}</tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="bot">
        <h2 id="bot">TEI against real Bank of Tanzania auctions</h2>
        <p>TEI was given the published average price and asked for the yield. All four bills match to four decimals. Bonds differ by less than 0.005 points, because the Bank averages the yields of many bids. You can repeat each one in the <Link href="/treasury-calculator">Treasury calculator</Link>.</p>
        <div className={styles.scroll} tabIndex={0} role="region" aria-label="Auction comparison table">
          <table className={styles.numbers}>
            <thead><tr><th scope="col">Security</th><th scope="col">Auction</th><th scope="col">Price per 100</th><th scope="col">Published yield</th><th scope="col">TEI yield</th></tr></thead>
            <tbody>
              {auctions.bonds.map((bond) => <tr key={bond.number + bond.auction}><th scope="row">Bond {bond.number}, matures {bond.maturity.slice(0, 4)}</th><td>{date(bond.auction)}</td><td>{bond.price}</td><td>{bond.yield}%</td><td>{bond.tei_yield}%</td></tr>)}
              {auctions.bills.map((bill) => <tr key={bill.days}><th scope="row">Bill, {bill.days} days</th><td>{date(bill.auction)}</td><td>{bill.price}</td><td>{bill.yield}%</td><td>{bill.tei_yield}%</td></tr>)}
            </tbody>
          </table>
        </div>
        <p className={styles.small}>Sources: {auctions.sources.map((source, index) => <span key={source.url}>{index ? "; " : ""}<a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a></span>)}. Retrieved {date(auctions.retrieved)}.</p>
      </section>

      <section aria-labelledby="models">
        <h2 id="models">TEI against outside finance libraries</h2>
        <p>Each model ran on random inputs and was compared with a library that shares none of TEI’s code. The table shows how many decimal places agreed in the worst case, relative to the size of the answer. Falling below the required number stops the change.</p>
        <div className={styles.scroll} tabIndex={0} role="region" aria-label="Model comparison table">
          <table className={styles.numbers}>
            <thead><tr><th scope="col">Measure</th><th scope="col">Compared with</th><th scope="col">Comparisons</th><th scope="col">Decimal places agreed</th><th scope="col">Required</th></tr></thead>
            <tbody>{validation.models.map((model) => <tr key={model.model}><th scope="row">{model.model}</th><td>{model.reference}</td><td>{model.comparisons}</td><td>{places(model.largest_difference)}</td><td>{places(model.tolerance)}</td></tr>)}</tbody>
          </table>
        </div>
        <p className={styles.small}>Run on {date(validation.generated_at)}, and repeated on every change. This proves the arithmetic. It does not prove that an assumption, such as a growth rate, is right.</p>
      </section>

      <section aria-labelledby="try">
        <h2 id="try">Help test TEI</h2>
        <p>The test takes about ten minutes, in English or Kiswahili. It asks for no name or contact details.</p>
        <Link className={`${styles.button} ${styles.primary}`} href="/user-test">Start the user test</Link>
      </section>
    </main>
  );
}
