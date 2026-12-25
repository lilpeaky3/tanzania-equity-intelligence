"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_ITEMS } from "../../lib/display";
import styles from "./app-nav.module.css";

export function AppNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Main menu" className={styles.nav}>
      {NAV_ITEMS.map(({ href, label, needsSignIn }) => {
        const active = href === "/" ? pathname === "/" : pathname.startsWith(href);

        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}>
            {label}
            {needsSignIn && <small>Sign in</small>}
          </Link>
        );
      })}
    </nav>
  );
}
