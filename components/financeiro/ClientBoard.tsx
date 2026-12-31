"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";
import { CaretDown, Check, CheckCircle, FileDashed, PaperPlaneTilt, ProhibitInset } from "@phosphor-icons/react";
import { BulkActionBar } from "./BulkActionBar";
import { SidePanel } from "./Dialog";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export type MonthState = "paid" | "overdue" | "pending" | "future" | "none";

export interface BoardRow {
  id: string;
  name: string;
  unit: string;
  brand: string;
  canceled: boolean;
  meta: boolean;
  openTotal: number;
  /** Valor da faixa em que o cliente está listado. */
  amount: number;
  /** "+ R$ 4.000 a vencer" */
  rest: string;
  due: string;
  dueTone: "overdue" | "pending" | "neutral" | "paid";
  step: { kind: "missing" | "ready" | "sent" | "done"; text: string };
  /** Na mesma ordem das colunas do cabeçalho. */
  months: { state: MonthState; title: string }[];
  preview: ReactNode;
}

export interface BoardGroup {
  key: string;
  title: string;
  total: number;
  rows: BoardRow[];
}

const DUE_CLASS: Record<BoardRow["dueTone"], string> = {
  overdue: "text-overdue-ink",
  pending: "text-pending-ink",
  neutral: "text-ink",
  paid: "text-paid-ink",
};

const STEP_ICON = {
  missing: FileDashed,
  ready: PaperPlaneTilt,
  sent: Check,
  done: CheckCircle,
};

const CELL_CLASS: Record<MonthState, string> = {
  paid: "bg-paid-bg text-paid-ink",
  overdue: "bg-overdue-solid text-white",
  pending: "text-pending-ink ring-[1.5px] ring-inset ring-pending-ink",
  future: "ring-1 ring-inset ring-border",
  none: "",
};

/** Quadradinho de um mês: cor e desenho dizem a mesma coisa. */
function MonthCell({ state, title }: { state: MonthState; title?: string }) {
  return (
    <span
      title={title}
      className={`flex h-[18px] w-[18px] items-center justify-center rounded-[5px] text-[12px] font-bold leading-none ${CELL_CLASS[state]}`}
    >
      {state === "paid" && <Check size={11} weight="bold" aria-hidden="true" />}
      {state === "overdue" && <span aria-hidden="true">!</span>}
      {state === "none" && <span aria-hidden="true" className="h-[3px] w-[3px] rounded-full bg-border" />}
      {title && <span className="sr-only">{title}</span>}
    </span>
  );
}

const GRID = "sm:grid-cols-[1.25rem_minmax(0,0.9fr)_minmax(0,1fr)_9.75rem_8rem] sm:gap-x-3";

/**
 * Lista de clientes com prévia ao lado. Em tela larga a prévia fica fixa à
 * direita e troca a cada clique ou seta do teclado; em tela menor ela abre no
 * painel lateral.
 */
export function ClientBoard({
  groups,
  months,
  initialId,
  segmentSuggestions,
}: {
  groups: BoardGroup[];
  months: { key: string; label: string; current: boolean }[];
  initialId?: string;
  segmentSuggestions: string[];
}) {
  const rows = groups.flatMap((g) => g.rows);
  const [selectedId, setSelectedId] = useState(initialId);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());

  // O filtro pode tirar o selecionado da lista: a prévia volta para o primeiro.
  const selected = rows.find((r) => r.id === selectedId) ?? rows[0];
  const marked = rows.filter((r) => checked.has(r.id));

  function select(row: BoardRow) {
    setSelectedId(row.id);
    // Guardado no endereço para a ficha do cliente voltar no mesmo lugar.
    const url = new URL(window.location.href);
    url.searchParams.set("c", row.id);
    window.history.replaceState(null, "", url);
  }

  function open(row: BoardRow) {
    select(row);
    if (!window.matchMedia("(min-width: 80rem)").matches) setSheetOpen(true);
  }

  function moveFocus(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step || !(e.target instanceof HTMLButtonElement) || !e.target.dataset.client) return;
    e.preventDefault();
    const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-client]")];
    const next = buttons[buttons.indexOf(e.target) + step];
    const row = rows.find((r) => r.id === next?.dataset.client);
    if (!next || !row) return;
    next.focus();
    select(row);
  }

  const toggle = <T,>(set: ReadonlySet<T>, value: T) => {
    const next = new Set(set);
    if (!next.delete(value)) next.add(value);
    return next;
  };

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21.5rem] 2xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0">
        <div className="rounded-3xl bg-card shadow-card" onKeyDown={moveFocus}>
          <div
            className={`sticky top-0 z-20 hidden items-center rounded-t-3xl bg-card px-4 pb-2 pt-3 text-[12px] font-medium text-muted shadow-[0_1px_0_var(--color-hairline)] sm:grid ${GRID}`}
          >
            <input
              type="checkbox"
              aria-label="Marcar todos os clientes da lista"
              checked={marked.length > 0 && marked.length === rows.length}
              onChange={(e) => setChecked(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())}
              className="h-4 w-4 cursor-pointer"
            />
            <span>Cliente</span>
            <span>Situação</span>
            <span className="grid grid-cols-6 justify-items-center">
              {months.map((m) => (
                <span key={m.key} className={m.current ? "font-semibold text-ink" : ""}>
                  {m.label}
                </span>
              ))}
            </span>
            <span className="text-right">Valor</span>
          </div>

          <div className="p-1.5">
            {groups.map((g) => {
              const isClosed = closed.has(g.key);
              return (
                <section key={g.key} className="pb-1.5 last:pb-0">
                  <h2>
                    <button
                      type="button"
                      aria-expanded={!isClosed}
                      onClick={() => setClosed(toggle(closed, g.key))}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold text-ink transition-colors hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
                    >
                      <CaretDown
                        size={12}
                        weight="bold"
                        aria-hidden="true"
                        className={`text-muted transition-transform ${isClosed ? "-rotate-90" : ""}`}
                      />
                      {g.title}
                      <span className="text-xs font-normal tabular-nums text-secondary-ink">
                        {g.rows.length} {g.rows.length === 1 ? "cliente" : "clientes"}
                        {g.total > 0 && ` · ${currency.format(g.total)}`}
                      </span>
                    </button>
                  </h2>

                  {!isClosed &&
                    g.rows.map((r) => {
                      const StepIcon = STEP_ICON[r.step.kind];
                      const isSelected = selected?.id === r.id;
                      return (
                        <div
                          key={r.id}
                          onClick={() => open(r)}
                          className={`grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-xl px-2.5 py-2 transition-colors hover:bg-surface ${GRID} ${
                            isSelected ? "xl:bg-surface xl:shadow-[inset_3px_0_0_var(--color-brand)]" : ""
                          }`}
                        >
                          <input
                            type="checkbox"
                            aria-label={`Marcar ${r.name}`}
                            checked={checked.has(r.id)}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => setChecked(toggle(checked, r.id))}
                            className="hidden h-4 w-4 cursor-pointer sm:block"
                          />
                          <span className="min-w-0">
                            <button
                              type="button"
                              data-client={r.id}
                              aria-pressed={isSelected}
                              title={r.name}
                              className={`block max-w-full truncate rounded text-left text-[14px] font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 ${
                                r.canceled ? "text-muted" : "text-ink"
                              }`}
                            >
                              {r.unit}
                            </button>
                            <span className="flex items-center gap-1.5 text-xs text-secondary-ink">
                              <span className="truncate">{r.brand}</span>
                              {r.meta && <span className="shrink-0 text-meta-ink">Meta</span>}
                              {r.canceled && (
                                <span className="inline-flex shrink-0 items-center gap-1">
                                  <ProhibitInset size={12} aria-hidden="true" />
                                  Cancelado
                                </span>
                              )}
                            </span>
                          </span>

                          <span className="order-3 col-span-2 flex min-w-0 flex-wrap items-center gap-x-2 sm:order-none sm:col-span-1 sm:block">
                            <span className={`block truncate text-[13px] font-medium ${DUE_CLASS[r.dueTone]}`}>
                              {r.due}
                            </span>
                            <span
                              title={r.step.text}
                              className="flex min-w-0 items-center gap-1 text-xs text-secondary-ink"
                            >
                              <StepIcon size={13} aria-hidden="true" className="shrink-0" />
                              <span className="truncate">{r.step.text}</span>
                            </span>
                          </span>

                          <span className="hidden grid-cols-6 justify-items-center sm:grid">
                            {r.months.map((m, i) => (
                              <MonthCell key={months[i].key} state={m.state} title={m.title} />
                            ))}
                          </span>

                          <span className="text-right tabular-nums">
                            <span className="block text-[14px] font-medium text-ink">
                              {r.amount > 0 ? currency.format(r.amount) : "—"}
                            </span>
                            {r.rest && (
                              <span className="block whitespace-nowrap text-xs text-secondary-ink">{r.rest}</span>
                            )}
                          </span>
                        </div>
                      );
                    })}
                </section>
              );
            })}
          </div>

          <div className="hidden flex-wrap items-center gap-x-4 gap-y-1.5 px-4 pb-3.5 pt-1 text-xs text-secondary-ink sm:flex">
            {(
              [
                ["paid", "Paga"],
                ["overdue", "Vencida"],
                ["pending", "Vence em até 7 dias"],
                ["future", "A vencer"],
                ["none", "Sem cobrança"],
              ] as const
            ).map(([state, label]) => (
              <span key={state} className="inline-flex items-center gap-1.5">
                <MonthCell state={state} />
                {label}
              </span>
            ))}
          </div>
        </div>
        {marked.length > 0 && (
          <BulkActionBar
            ids={marked.map((r) => r.id)}
            summary={`${marked.length} ${marked.length === 1 ? "cliente" : "clientes"} · ${currency.format(
              marked.reduce((s, r) => s + r.openTotal, 0),
            )}`}
            segmentSuggestions={segmentSuggestions}
            onClear={() => setChecked(new Set())}
          />
        )}
      </div>

      {selected && (
        <aside
          aria-label={`Prévia de ${selected.name}`}
          className="sticky top-4 hidden max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-3xl bg-card p-5 shadow-card xl:block"
        >
          <h2 className="text-[20px] font-semibold leading-tight tracking-[-0.02em] text-ink">{selected.unit}</h2>
          <p className="mb-4 mt-0.5 text-xs text-secondary-ink">
            {selected.brand}
            {selected.canceled && " · Cancelado"}
          </p>
          <div key={selected.id}>{selected.preview}</div>
        </aside>
      )}

      {selected && (
        <SidePanel
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          title={selected.unit}
          description={selected.brand}
        >
          {sheetOpen && <div className="pb-4">{selected.preview}</div>}
        </SidePanel>
      )}
    </div>
  );
}
