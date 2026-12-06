"use client";

import { useId, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { XIcon } from "@/components/icons";
import Modal from "@/components/Modal";

import styles from "./deskDialog.module.css";

type DeskDialogProps = {
  title: string;
  icon: ReactNode;
  detail?: ReactNode;
  onClose: () => void;
  naturalGas?: boolean;
  wide?: boolean;
  children: ReactNode;
};

export default function DeskDialog({ title, icon, detail, onClose, naturalGas = false, wide = false, children }: DeskDialogProps) {
  const titleId = useId();
  if (typeof document === "undefined") return null;

  return createPortal(
    <Modal onClose={onClose} ariaLabelledBy={titleId} className={`${styles.dialog} ${wide ? styles.wide : ""}`}>
      <header data-natural-gas={naturalGas || undefined} className={styles.header}>
        <span aria-hidden="true" className={styles.icon}>{icon}</span>
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className={styles.title}>{title}</h2>
          {detail && <div className={styles.detail}>{detail}</div>}
        </div>
        <button type="button" aria-label="Close" onClick={onClose} className={styles.close}>
          <XIcon className="size-4" />
        </button>
      </header>
      <div className={styles.body}>{children}</div>
    </Modal>,
    document.body,
  );
}

export function DialogFigures({ figures }: { figures: readonly { label: string; value: ReactNode; featured?: boolean }[] }) {
  return (
    <dl className={styles.figures}>
      {figures.map(({ label, value, featured }) => (
        <div key={label} data-featured={featured || undefined} className={styles.figure}>
          <dt className={styles.figureLabel}>{label}</dt>
          <dd className={styles.figureValue}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
