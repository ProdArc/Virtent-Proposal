"use client";

import { useState, useTransition, type FormEvent } from "react";
import { SidePanel, usePanel } from "./Dialog";
import { toast } from "./Toast";
import { btnPrimary, btnSecondary } from "./ui";
import { registerPaymentAction } from "@/app/financeiro/[id]/actions";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function localToday(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function shiftDay(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Registra que uma cobrança foi recebida, com a data em que o dinheiro caiu. */
export function RegisterPaymentButton({
  clientId,
  clientName,
  billingId,
  what,
  amount,
  dueLabel,
  warning,
  variant = "primary",
}: {
  clientId: string;
  clientName: string;
  /** Ausente = implantação. */
  billingId?: string;
  /** "Mensalidade de dezembro de 2026" */
  what: string;
  amount: number;
  dueLabel: string;
  warning?: string;
  variant?: "primary" | "secondary";
}) {
  const panel = usePanel();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [date, setDate] = useState("");
  const today = localToday();
  const formId = `receber-${billingId ?? clientId}`;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setError("");
    startTransition(async () => {
      const result = await registerPaymentAction(data).catch(() => ({
        error: "Não foi possível registrar. Tente de novo.",
      }));
      if (result.error) {
        setError(result.error);
        return;
      }
      panel.hide();
      toast(`Recebimento de ${currency.format(amount)} registrado`);
    });
  }

  return (
    <>
      <button
        type="button"
        className={variant === "primary" ? btnPrimary : btnSecondary}
        onClick={() => {
          setError("");
          setDate(localToday());
          panel.show();
        }}
      >
        Registrar recebimento
      </button>

      {panel.mounted && (
        <SidePanel
          key={panel.key}
          open={panel.open}
          onClose={panel.hide}
          busy={pending}
          title="Registrar recebimento"
          description={clientName}
          actions={(close) => (
            <>
              <button type="button" className={btnSecondary} disabled={pending} onClick={close}>
                Voltar
              </button>
              <button type="submit" form={formId} className={btnPrimary} disabled={pending}>
                {pending ? "Registrando..." : `Registrar ${currency.format(amount)}`}
              </button>
            </>
          )}
        >
          <p className="text-[28px] font-semibold leading-none tracking-[-0.02em] tabular-nums">
            {currency.format(amount)}
          </p>
          <p className="mt-2 text-muted">{what}</p>
          <p className="text-xs text-secondary-ink">{dueLabel}</p>

          {warning && (
            <p className="mt-4 rounded-lg bg-pending-bg px-3 py-2 text-xs text-pending-ink">{warning}</p>
          )}

          <form id={formId} onSubmit={submit} className="mt-6">
            <input type="hidden" name="clientId" value={clientId} />
            <input type="hidden" name="billingId" value={billingId ?? ""} />
            <label htmlFor={`${formId}-data`} className="mb-1.5 block text-[13px] font-medium text-muted">
              Data em que o dinheiro caiu
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id={`${formId}-data`}
                name="date"
                type="date"
                required
                max={today}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${formId}-erro` : undefined}
                className="w-44 rounded-lg border border-border bg-control px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
              />
              <button type="button" className={btnSecondary} onClick={() => setDate(today)}>
                Hoje
              </button>
              <button type="button" className={btnSecondary} onClick={() => setDate(shiftDay(today, -1))}>
                Ontem
              </button>
            </div>
            <p className="mt-2 text-xs text-secondary-ink">
              É a data que aparece no Caixa e no DRE. Dá para desfazer depois, na ficha do cliente.
            </p>
            {error && (
              <p id={`${formId}-erro`} role="alert" className="mt-3 text-xs font-medium text-overdue-ink">
                {error}
              </p>
            )}
          </form>
        </SidePanel>
      )}
    </>
  );
}
