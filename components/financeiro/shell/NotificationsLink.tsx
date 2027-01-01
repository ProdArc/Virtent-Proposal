"use client";

import { Bell } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { PendingPulse } from "./FinanceNav";

const HREF = "/financeiro/notificacoes";
const ENDPOINT = `${HREF}/novas`;
const REFRESH_MS = 5 * 60_000;
// O menu do computador e o topo do celular usam o mesmo número: uma busca serve aos dois.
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

function useUnread(): number {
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

/** Fica na tela de notificações: abrir é o que marca como visto. */
export function MarkSeen() {
  useEffect(() => {
    fetch(ENDPOINT, { method: "POST" })
      .then((response) => {
        if (!response.ok) return;
        lastFetch = 0;
        return refresh();
      })
      .catch(() => {});
  }, []);
  return null;
}

const label = (n: number) => (n === 0 ? "Notificações" : `Notificações, ${n} ${n === 1 ? "nova" : "novas"}`);
const shown = (n: number) => (n > 99 ? "99+" : n);

/** Item do menu lateral. */
export function NotificationsSidebarLink() {
  const unread = useUnread();
  const isActive = usePathname().startsWith(HREF);
  return (
    <Link
      href={HREF}
      aria-label={label(unread)}
      aria-current={isActive ? "page" : undefined}
      className={`mt-0.5 flex h-9 items-center gap-3 rounded-lg px-2.5 text-[14.5px] font-medium transition-colors pointer-coarse:h-11 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${
        isActive ? "bg-track text-ink" : "text-muted hover:bg-track/60 hover:text-ink"
      }`}
    >
      <PendingPulse>
        <Bell size={18} weight={isActive ? "fill" : "regular"} aria-hidden="true" />
      </PendingPulse>
      Notificações
      {unread > 0 && (
        <span className="ml-auto min-w-5 rounded-md bg-brand px-1.5 text-center text-[12px] font-medium leading-5 tabular-nums text-white">
          {shown(unread)}
        </span>
      )}
    </Link>
  );
}

/** Sino do topo, no celular. */
export function NotificationsBell() {
  const unread = useUnread();
  return (
    <Link
      href={HREF}
      aria-label={label(unread)}
      className="relative flex h-10 w-10 items-center justify-center rounded-full bg-card text-muted shadow-card transition-colors active:bg-neutral-bg"
    >
      <PendingPulse>
        <Bell size={20} aria-hidden="true" />
      </PendingPulse>
      {unread > 0 && (
        <span className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-brand px-1 text-center text-[11px] font-medium leading-[18px] tabular-nums text-white">
          {shown(unread)}
        </span>
      )}
    </Link>
  );
}
