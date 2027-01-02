"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";

export const NOTIFICATIONS_HREF = "/financeiro/notificacoes";
const ENDPOINT = `${NOTIFICATIONS_HREF}/novas`;
const REFRESH_MS = 5 * 60_000;
// O menu do computador e a barra do celular usam o mesmo número: uma busca serve aos dois.
const MIN_GAP_MS = 30_000;

let count = 0;
let lastFetch = 0;
let latest = 0;
const listeners = new Set<() => void>();

function setCount(next: number) {
  count = next;
  listeners.forEach((notify) => notify());
}

async function refresh() {
  if (Date.now() - lastFetch < MIN_GAP_MS) return;
  lastFetch = Date.now();
  const mine = ++latest;
  try {
    const response = await fetch(ENDPOINT, { cache: "no-store" });
    if (!response.ok) return;
    const next = Number((await response.json()).count) || 0;
    // Uma busca anterior à marcação de visto pode chegar depois dela.
    if (mine === latest) setCount(next);
  } catch {
    // Sem internet, o número anterior continua valendo.
  }
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => listeners.delete(notify);
};

export function useUnread(): number {
  const pathname = usePathname();
  useEffect(() => {
    refresh();
  }, [pathname]);
  useEffect(() => {
    const whenVisible = () => document.visibilityState === "visible" && refresh();
    const timer = window.setInterval(whenVisible, REFRESH_MS);
    document.addEventListener("visibilitychange", whenVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", whenVisible);
    };
  }, []);
  return useSyncExternalStore(subscribe, () => count, () => 0);
}

export function markSeen() {
  fetch(ENDPOINT, { method: "POST" })
    .then((response) => {
      if (!response.ok) return;
      lastFetch = 0;
      return refresh();
    })
    .catch(() => {});
}

export const unreadLabel = (n: number) => (n === 0 ? "Notificações" : `Notificações, ${n} ${n === 1 ? "nova" : "novas"}`);
export const unreadShown = (n: number) => (n > 99 ? "99+" : n);
