import type { ReactNode } from "react";

import styles from "./store-order-invoice.module.css";

export function StoreOrderPrintHeader({ title }: { title: ReactNode }) {
  return (
    <header className={styles.header}>
      <h2 className={styles.title}>{title}</h2>
      {/* eslint-disable-next-line @next/next/no-img-element -- print document, fixed small asset */}
      <img
        className={styles.logo}
        src="/images/logo-horizontal.png"
        alt="Natural Farming Vietnam"
      />
    </header>
  );
}
