"use client";

import { useMemo, useState } from "react";
import { useLanguage, useText } from "@/lib/i18n";
import styles from "../evidence/evidence.module.css";
import { decodeResults, encodeResult, resultsCsv, ROLES, STATEMENTS, summarise, susScore, TASKS, type Role } from "./model";

const ROLE_NAMES: Record<Role, [string, string]> = { student: ["Student", "Mwanafunzi"], investor: ["Investor", "Mwekezaji"], teacher: ["Teacher or researcher", "Mwalimu au mtafiti"], other: ["Other", "Mwingine"] };

export function UserTest() {
  const t = useText();
  const language = useLanguage();
  const [role, setRole] = useState<Role>("student");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [ratings, setRatings] = useState<number[]>(() => Array(STATEMENTS.length).fill(0));
  const [finished, setFinished] = useState<string | null>(null);
  const [copied, setCopied] = useState("");
  const [pasted, setPasted] = useState("");

  const score = susScore(ratings);
  const unanswered = ratings.filter((rating) => rating === 0).length;
  const done = TASKS.map((task) => task.right(answers[task.id] ?? ""));
  const collected = useMemo(() => decodeResults(pasted), [pasted]);
  const summary = summarise(collected);
  const percent = (share: number) => `${Math.round(share * 100)}%`;

  function finish() {
    setFinished(encodeResult({ date: new Date().toISOString().slice(0, 10), role, language, tasks: done, sus: ratings }));
    setCopied("");
  }
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setCopied(t("Copied.", "Imenakiliwa.")); }
    catch { setCopied(t("Could not copy. Press and hold the line to copy it.", "Imeshindikana kunakili. Bonyeza na ushikilie mstari kuunakili.")); }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([resultsCsv(collected)], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url; link.download = "TEI-user-test-results.csv"; link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className={styles.page} lang={language}>
      <header>
        <h1>{t("Help test TEI", "Saidia kujaribu TEI")}</h1>
        <p>{t("Five small tasks and ten questions, about ten minutes. We are testing TEI, not you. Do not write your name. Nothing is sent until you choose to share it.", "Kazi ndogo tano na maswali kumi, kama dakika kumi. Tunajaribu TEI, si wewe. Usiandike jina lako. Hakuna kinachotumwa mpaka uchague kushiriki.")}</p>
      </header>

      <section aria-labelledby="tasks">
        <h2 id="tasks">{t("Tasks", "Kazi")}</h2>
        <p>{t("Open each page, find the answer, then come back here. Leave the answer empty if you cannot find it.", "Fungua kila ukurasa, tafuta jibu, kisha rudi hapa. Acha wazi kama hujalipata.")}</p>
        <label className={styles.row}>{t("I am a", "Mimi ni")}
          <select value={role} onChange={(event) => { setRole(event.target.value as Role); setFinished(null); }}>{ROLES.map((name) => <option key={name} value={name}>{t(...ROLE_NAMES[name])}</option>)}</select>
        </label>
        {TASKS.map((task, index) => (
          <div key={task.id} className={styles.task}>
            <p id={`task-${task.id}`}>{index + 1}. {t(task.en, task.sw)}</p>
            <div className={styles.row}>
              <a className={styles.button} href={task.href} target="_blank" rel="noopener">{t("Open the page", "Fungua ukurasa")}</a>
              {task.choices
                ? <select aria-labelledby={`task-${task.id}`} value={answers[task.id] ?? ""} onChange={(event) => { setAnswers({ ...answers, [task.id]: event.target.value }); setFinished(null); }}>
                    <option value="">{t("Choose an answer", "Chagua jibu")}</option>
                    {task.choices.map((choice) => <option key={choice.value} value={choice.value}>{t(choice.en, choice.sw)}</option>)}
                  </select>
                : <input type="text" aria-labelledby={`task-${task.id}`} placeholder={t("Your answer", "Jibu lako")} maxLength={60} value={answers[task.id] ?? ""} onChange={(event) => { setAnswers({ ...answers, [task.id]: event.target.value }); setFinished(null); }} />}
            </div>
          </div>
        ))}
      </section>

      <section aria-labelledby="scale">
        <h2 id="scale">{t("How was it?", "Ilikuwaje?")}</h2>
        <p>{t("1 means you strongly disagree. 5 means you strongly agree.", "1 ni hukubaliani kabisa. 5 ni unakubaliana kabisa.")}</p>
        {STATEMENTS.map((statement, index) => (
          <fieldset key={statement.en} className={styles.scale}>
            <legend>{index + 1}. {t(statement.en, statement.sw)}</legend>
            <div>{[1, 2, 3, 4, 5].map((value) => (
              <label key={value}><input type="radio" name={`s${index}`} checked={ratings[index] === value} onChange={() => { setRatings(ratings.map((old, i) => (i === index ? value : old))); setFinished(null); }} />{value}</label>
            ))}</div>
          </fieldset>
        ))}
        <button type="button" className={`${styles.button} ${styles.primary}`} disabled={score === null} onClick={finish}>{t("Finish", "Maliza")}</button>
        {score === null ? <p className={styles.small}>{t(`${unanswered} statements left.`, `Bado kauli ${unanswered}.`)}</p> : null}
        <div aria-live="polite">
          {finished ? <>
            <p>{t(`You completed ${done.filter(Boolean).length} of ${TASKS.length} tasks. Usability score: ${score} of 100.`, `Umekamilisha kazi ${done.filter(Boolean).length} kati ya ${TASKS.length}. Alama ya urahisi: ${score} kati ya 100.`)}</p>
            <p>{t("Send this line to the person who invited you. It holds your answers and nothing else.", "Tuma mstari huu kwa aliyekualika. Una majibu yako tu.")}</p>
            <code className={styles.code}>{finished}</code>
            <p className={styles.row}>
              <button type="button" className={styles.button} onClick={() => copy(finished)}>{t("Copy", "Nakili")}</button>
              <a className={styles.button} href={`https://wa.me/?text=${encodeURIComponent(finished)}`} target="_blank" rel="noopener noreferrer">{t("Share on WhatsApp", "Tuma kwa WhatsApp")}</a>
              <span role="status">{copied}</span>
            </p>
          </> : null}
        </div>
      </section>

      <section aria-labelledby="collect">
        <h2 id="collect">{t("For the researcher", "Kwa mtafiti")}</h2>
        <p>{t("Paste the messages you received. Extra words are ignored and repeated lines count once.", "Bandika ujumbe uliopokea. Maneno ya ziada hupuuzwa na mstari uliorudiwa huhesabiwa mara moja.")}</p>
        <textarea aria-label={t("Received results", "Matokeo yaliyopokelewa")} value={pasted} onChange={(event) => setPasted(event.target.value)} placeholder="TEI1|2027-01-05|student|sw|11101|4242424242" />
        {summary ? <>
          <p><span className={styles.big}>{summary.averageScore.toFixed(1)}</span> {t(`average usability score from ${summary.people} people. 68 is the usual average.`, `wastani wa alama ya urahisi kutoka watu ${summary.people}. Wastani wa kawaida ni 68.`)}</p>
          <div className={styles.scroll}><table>
            <thead><tr><th scope="col">{t("Task", "Kazi")}</th><th scope="col">{t("Completed", "Waliokamilisha")}</th></tr></thead>
            <tbody>{TASKS.map((task, index) => <tr key={task.id}><th scope="row">{t(task.en, task.sw)}</th><td>{percent(summary.taskSuccess[index])}</td></tr>)}</tbody>
          </table></div>
          <button type="button" className={styles.button} onClick={download}>{t("Download as a spreadsheet file", "Pakua kama faili la jedwali")}</button>
        </> : null}
      </section>
    </main>
  );
}
