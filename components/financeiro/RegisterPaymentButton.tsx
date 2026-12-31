"use client";

import { DateField } from "./DateField";
import { FormPanel } from "./FormPanel";
import { btnPrimary, btnSecondary } from "./ui";
import { registerPaymentAction } from "@/app/financeiro/[id]/actions";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** Valor em destaque no alto do painel de recebimento. */
export function AmountSummary({ amount, what, due }: { amount: number; what: string; due: string }) {
  return (
    <div>
      <p className="text-[28px] font-semibold leading-none tracking-[-0.02em] tabular-nums">
        {currency.format(amount)}
      </p>
      <p className="mt-2 text-muted">{what}</p>
      <p className="text-xs text-secondary-ink">{due}</p>
    </div>
  );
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
  label = "Registrar recebimento",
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
  label?: string;
}) {
  return (
    <FormPanel
      button={label}
      buttonClass={variant === "primary" ? btnPrimary : btnSecondary}
      title="Registrar recebimento"
      description={clientName}
      submit={`Registrar ${currency.format(amount)}`}
      submitting="Registrando..."
      action={registerPaymentAction}
      success={() => `Recebimento de ${currency.format(amount)} registrado`}
    >
      <AmountSummary amount={amount} what={what} due={dueLabel} />
      {warning && (
        <p className="rounded-lg bg-pending-bg px-3 py-2 text-xs text-pending-ink">{warning}</p>
      )}
      <input type="hidden" name="clientId" value={clientId} />
      <input type="hidden" name="billingId" value={billingId ?? ""} />
      <DateField
        label="Data em que o dinheiro caiu"
        hint="É a data que aparece no Caixa e no DRE. Dá para desfazer depois, na ficha do cliente."
      />
    </FormPanel>
  );
}
