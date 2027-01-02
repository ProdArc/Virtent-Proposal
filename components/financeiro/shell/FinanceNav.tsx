"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  Bell,
  CalendarDots,
  ChartLineUp,
  HandCoins,
  Gear,
  Receipt,
  Wallet,
  type Icon,
} from "@phosphor-icons/react";
import { NOTIFICATIONS_HREF, unreadLabel, unreadShown, useUnread } from "./unread";

type NavKey = "receber" | "pagar" | "caixa" | "dashboard" | "notificacoes" | "programacao";

type NavItem = { key: NavKey; label: string; href: string; icon: Icon };

const MAIN_ITEMS: NavItem[] = [
  { key: "receber", label: "A receber", href: "/financeiro", icon: HandCoins },
  { key: "pagar", label: "A pagar", href: "/financeiro/pagar", icon: Receipt },
  { key: "caixa", label: "Caixa", href: "/financeiro/caixa", icon: Wallet },
];
const DASHBOARD: NavItem = { key: "dashboard", label: "Dashboard", href: "/financeiro/dashboard", icon: ChartLineUp };

const BOTTOM_ITEMS: NavItem[] = [
  ...MAIN_ITEMS,
  { key: "notificacoes", label: "Notificações", href: NOTIFICATIONS_HREF, icon: Bell },
  DASHBOARD,
];

/** Programação não cabe na barra do celular: lá se chega por Notificações e Boletos. Notificações tem link próprio. */
const SIDEBAR_ITEMS: NavItem[] = [
  ...MAIN_ITEMS,
  DASHBOARD,
  { key: "programacao", label: "Programação", href: "/financeiro/programacao", icon: CalendarDots },
];

/**
 * Qual item do menu a rota atual pertence. O que não é de nenhum outro (lista
 * de clientes, ficha do cliente) é "A receber". Configurações tem atalho próprio.
 */
function activeKey(pathname: string): NavKey | null {
  if (pathname.startsWith("/financeiro/config")) return null;
  if (pathname.startsWith(NOTIFICATIONS_HREF)) return "notificacoes";
  if (pathname.startsWith("/financeiro/pagar")) return "pagar";
  if (pathname.startsWith("/financeiro/caixa")) return "caixa";
  if (pathname.startsWith("/financeiro/dashboard")) return "dashboard";
  if (pathname.startsWith("/financeiro/programacao")) return "programacao";
  return "receber";
}

/**
 * O ícone pulsa enquanto a tela clicada não chega. Não trocar por loading.tsx:
 * nesta versão do Next ele trava os filtros, que só mudam o final do endereço.
 */
export function PendingPulse({ children }: { children: ReactNode }) {
  const { pending } = useLinkStatus();
  return (
    <span data-pending={pending || undefined} className={pending ? "animate-pulse [animation-delay:150ms]" : ""}>
      {children}
    </span>
  );
}

/** Menu lateral (desktop). */
export function FinanceSidebarNav() {
  const active = activeKey(usePathname());
  return (
    <nav aria-label="Financeiro" className="flex flex-col gap-0.5">
      {SIDEBAR_ITEMS.map(({ key, label, href, icon: IconCmp }) => {
        const isActive = key === active;
        return (
          <Link
            key={key}
            href={href}
            aria-current={isActive ? "page" : undefined}
            className={`flex h-9 items-center gap-3 rounded-lg px-2.5 text-[14.5px] font-medium transition-colors pointer-coarse:h-11 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${
              isActive ? "bg-track text-ink" : "text-muted hover:bg-track/60 hover:text-ink"
            }`}
          >
            <PendingPulse>
              <IconCmp size={18} weight={isActive ? "fill" : "regular"} aria-hidden="true" />
            </PendingPulse>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Atalho de Configurações no pé do menu lateral. */
export function FinanceSettingsLink() {
  const isActive = usePathname().startsWith("/financeiro/config");
  return (
    <Link
      href="/financeiro/config"
      aria-current={isActive ? "page" : undefined}
      className={`flex h-9 items-center gap-3 rounded-lg px-2.5 text-[13.5px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${
        isActive ? "bg-track text-ink" : "text-muted hover:bg-track/60 hover:text-ink"
      }`}
    >
      <PendingPulse>
        <Gear size={18} weight={isActive ? "fill" : "regular"} aria-hidden="true" />
      </PendingPulse>
      Configurações
    </Link>
  );
}

/**
 * Barra de abas flutuante (celular e tablet). O indicador "desliza" de uma
 * aba pra outra em vez de simplesmente trocar de cor — mesma ideia da barra
 * de abas "liquid glass" do iOS 26: mede a posição real do item ativo (em
 * pixel, via ref) e anima até lá com uma curva com leve "overshoot" de mola.
 */
export function FinanceBottomNav() {
  const active = activeKey(usePathname());
  const unread = useUnread();
  const activeIndex = BOTTOM_ITEMS.findIndex((item) => item.key === active);

  const listRef = useRef<HTMLUListElement>(null);
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    const el = itemRefs.current[activeIndex];
    if (!list || !el) return;

    const measure = () => setPill({ left: el.offsetLeft, width: el.offsetWidth });
    measure();

    const ro = new ResizeObserver(measure);
    ro.observe(list);
    return () => ro.disconnect();
  }, [activeIndex]);

  return (
    <nav
      aria-label="Financeiro"
      className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 mx-auto max-w-md rounded-3xl bg-card/95 p-1.5 shadow-float ring-1 ring-hairline backdrop-blur lg:hidden"
    >
      <ul ref={listRef} className="relative grid grid-cols-[repeat(5,auto)] gap-1">
        {pill && activeIndex >= 0 && (
          <span
            aria-hidden="true"
            style={{
              left: pill.left,
              width: pill.width,
              transitionProperty: "left, width",
              transitionDuration: "420ms",
              transitionTimingFunction: "cubic-bezier(0.34, 1.56, 0.64, 1)",
            }}
            className="absolute inset-y-0 z-0 rounded-2xl bg-brand-light"
          />
        )}
        {BOTTOM_ITEMS.map(({ key, label, href, icon: IconCmp }, index) => {
          const isActive = key === active;
          const news = key === "notificacoes" ? unread : 0;
          return (
            <li key={key} ref={(node) => { itemRefs.current[index] = node; }} className="relative z-10">
              <Link
                href={href}
                aria-label={news > 0 ? unreadLabel(news) : undefined}
                aria-current={isActive ? "page" : undefined}
                className={`relative flex h-14 flex-col items-center justify-center gap-0.5 rounded-2xl text-[12px] font-medium tracking-[-0.01em] transition duration-200 active:scale-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${
                  isActive ? "text-brand-ink" : "text-secondary-ink"
                }`}
              >
                <PendingPulse>
                  <IconCmp
                    size={22}
                    weight={isActive ? "fill" : "regular"}
                    aria-hidden="true"
                    style={{
                      transitionProperty: "transform",
                      transitionDuration: "420ms",
                      transitionTimingFunction: "cubic-bezier(0.34, 1.56, 0.64, 1)",
                    }}
                    className={isActive ? "scale-110" : "scale-100"}
                  />
                </PendingPulse>
                {label}
                {news > 0 && (
                  <span className="absolute left-1/2 top-1 ml-1 min-w-[18px] rounded-full bg-brand px-1 text-center text-[11px] font-medium leading-[18px] tabular-nums text-white">
                    {unreadShown(news)}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
