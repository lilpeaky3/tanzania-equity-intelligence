"use client";

import { useState } from "react";
import styles from "../evidence/evidence.module.css";
import { checkFile, COLUMNS, type FileCheck, type FileKind } from "./dse-file";

const MAX_BYTES = 25 * 1024 * 1024;
const count = (value: number, one: string, many = `${one}s`) => `${value.toLocaleString("en-GB")} ${value === 1 ? one : many}`;

export function DseFileCheck() {
  const [kind, setKind] = useState<FileKind>("equity_daily_bar");
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [error, setError] = useState("");

  let result: FileCheck | null = null, unreadable = error;
  if (file) {
    try { result = checkFile(kind, file.text); } catch (cause) { unreadable = cause instanceof Error ? cause.message : "This file could not be read."; }
  }

  async function open(chosen: File | undefined) {
    setFile(null); setError("");
    if (!chosen) return;
    if (!chosen.name.toLowerCase().endsWith(".csv")) { setError("Choose a CSV file. In Excel, use Save as, then CSV UTF-8."); return; }
    if (chosen.size > MAX_BYTES) { setError("This file is larger than 25 MB. Split it into smaller files."); return; }
    setFile({ name: chosen.name, text: await chosen.text() });
  }

  function template() {
    const url = URL.createObjectURL(new Blob([`${COLUMNS[kind].join(",")}\n`], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url; link.download = kind === "equity_daily_bar" ? "tei-share-prices-template.csv" : "tei-index-template.csv"; link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section aria-labelledby="check">
      <h2 id="check">Check a DSE file</h2>
      <p>Choose a CSV file to see whether TEI can import it. The file is read in your browser and is not sent anywhere.</p>
      <div className={styles.row}>
        <label>Contents <select value={kind} onChange={(event) => setKind(event.target.value as FileKind)}><option value="equity_daily_bar">Daily share prices</option><option value="index_daily_level">Daily index levels</option></select></label>
        <label className={`${styles.button} ${styles.primary}`}>Choose a file<input className={styles.hiddenFile} type="file" accept=".csv,text/csv" onChange={(event) => { void open(event.target.files?.[0]); event.target.value = ""; }} /></label>
        <button type="button" className={styles.button} onClick={template}>Download an empty template</button>
      </div>
      <div aria-live="polite">
        {unreadable ? <p className={styles.result} data-ok="false">{unreadable}</p> : null}
        {file && result ? <Result name={file.name} kind={kind} result={result} /> : null}
      </div>
    </section>
  );
}

function Result({ name, kind, result }: { name: string; kind: FileKind; result: FileCheck }) {
  if (result.missing.length) {
    return (
      <div className={styles.result} data-ok="false">
        <strong>{name} cannot be imported yet. {count(result.missing.length, "column is", "columns are")} missing.</strong>
        <p>Missing: {result.missing.join(", ")}.</p>
        {result.extra.length ? <p>Columns TEI does not know: {result.extra.join(", ")}. If one of these holds a missing value, rename it.</p> : null}
      </div>
    );
  }
  const ready = result.good > 0 && result.problems.length === 0;
  const names = kind === "equity_daily_bar" ? count(result.codes, "share") : count(result.codes, "index", "indices");
  return (
    <div className={styles.result} data-ok={ready}>
      <strong>{result.good ? `${count(result.good, "row")} of ${result.rows.toLocaleString("en-GB")} in ${name} can be imported.` : `No row in ${name} can be imported.`}</strong>
      {result.good ? <p>{names}, {result.from === result.to ? result.from : `${result.from} to ${result.to}`}.{result.repeated ? ` ${count(result.repeated, "repeated row")} would be skipped.` : ""}</p> : null}
      {result.extra.length ? <p>These extra columns would be ignored: {result.extra.join(", ")}.</p> : null}
      {result.problems.length ? <>
        <p>{count(result.problems.length, "row")} would be set aside:</p>
        <ul>{result.problems.slice(0, 10).map(({ row, problem }) => <li key={row}>Row {row}: {problem}.</li>)}</ul>
        {result.problems.length > 10 ? <p>And {count(result.problems.length - 10, "more row")}.</p> : null}
      </> : null}
    </div>
  );
}
