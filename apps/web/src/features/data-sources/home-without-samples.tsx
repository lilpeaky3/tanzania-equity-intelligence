"use client";

import Link from "next/link";
import { navigationGroups } from "@/components/navigation";
import { useLanguage, useText } from "@/lib/i18n";
import styles from "../evidence/evidence.module.css";

/** The start page once sample prices are switched off: every tool that still has real inputs. */
export function HomeWithoutSamples() {
  const t = useText();
  return (
    <main className={styles.page} lang={useLanguage()}>
      <header>
        <h1>Tanzania Equity Intelligence</h1>
        <p>{t("Sample prices are switched off. These tools work with your own figures, published auctions and approved company reports.", "Bei za mfano zimezimwa. Zana hizi zinatumia takwimu zako, minada iliyochapishwa na ripoti za kampuni zilizoidhinishwa.")}</p>
        <Link className={`${styles.button} ${styles.primary}`} href="/data-sources">{t("See where the data comes from", "Ona data zinatoka wapi")}</Link>
      </header>
      {navigationGroups.map((group) => ({ ...group, items: group.items.filter((item) => item.href !== "/") })).filter((group) => group.items.length).map((group) => (
        <section key={group.label}>
          <h2>{t(group.label, group.sw)}</h2>
          <ul className={styles.links}>{group.items.map((item) => <li key={item.href}><Link href={item.href}>{t(item.label, item.sw)}</Link></li>)}</ul>
        </section>
      ))}
    </main>
  );
}
