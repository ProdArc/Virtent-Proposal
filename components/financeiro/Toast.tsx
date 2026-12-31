"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle, WarningCircle } from "@phosphor-icons/react";

const EVENT = "fin-toast";
type Item = { id: number; text: string; tone: "ok" | "error" };

/** Aviso curto no pé da tela: "Recebimento registrado". */
export function toast(text: string, tone: Item["tone"] = "ok") {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { id: Date.now(), text, tone } }));
}

export function Toaster() {
  const ref = useRef<HTMLDivElement>(null);
  const [item, setItem] = useState<Item | null>(null);

  useEffect(() => {
    const listen = (e: Event) => setItem((e as CustomEvent<Item>).detail);
    window.addEventListener(EVENT, listen);
    return () => window.removeEventListener(EVENT, listen);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el || !item) return;
    // Reabrir a cada aviso é o que o coloca por cima de um <dialog> aberto.
    if (el.matches(":popover-open")) el.hidePopover();
    el.showPopover();
    const timer = window.setTimeout(() => el.hidePopover(), item.tone === "error" ? 6000 : 3500);
    return () => window.clearTimeout(timer);
  }, [item]);

  return (
    <div
      ref={ref}
      popover="manual"
      role={item?.tone === "error" ? "alert" : "status"}
      className="fin-toast inset-auto bottom-[calc(6rem+env(safe-area-inset-bottom))] left-1/2 m-0 w-max max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-2xl bg-strong px-3.5 py-2.5 text-[13px] font-medium text-on-strong shadow-pop lg:bottom-6"
    >
      {item && (
        <span className="flex items-center gap-2">
          {item.tone === "error" ? (
            <WarningCircle size={16} weight="fill" aria-hidden="true" />
          ) : (
            <CheckCircle size={16} weight="fill" aria-hidden="true" />
          )}
          {item.text}
        </span>
      )}
    </div>
  );
}
