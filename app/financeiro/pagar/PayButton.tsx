"use client";

import { useState } from "react";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { DateField } from "@/components/financeiro/DateField";
import { FormPanel } from "@/components/financeiro/FormPanel";
import { btnPrimary, btnSecondary, labelClass } from "@/components/financeiro/ui";
import { partialPayAction } from "./actions";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** Registra o pagamento de uma conta: tudo ou uma parte, com a data em que saiu do banco. */
export function PayButton({
  id,
  supplier,
  title,
  remaining,
  dueText,
  variant = "secondary",
}: {
  id: string;
  supplier: string;
  title: string;
  remaining: number;
  dueText: string;
  variant?: "primary" | "secondary";
}) {
  const [amount, setAmount] = useState(remaining);
  const left = Math.round((remaining - amount) * 100) / 100;

  return (
    <FormPanel
      button="Registrar pagamento"
      buttonClass={variant === "primary" ? btnPrimary : btnSecondary}
      title="Registrar pagamento"
      description={supplier}
      submit={`Registrar ${currency.format(Math.min(amount, remaining))}`}
      submitting="Registrando..."
      onOpen={() => setAmount(remaining)}
      action={async (data) => {
        if (amount <= 0) return { error: "Informe quanto foi pago." };
        if (left < 0) return { error: `Faltam ${currency.format(remaining)}. O valor não pode ser maior que isso.` };
        await partialPayAction(data);
        return {};
      }}
      success={() => `Pagamento de ${currency.format(amount)} registrado`}
    >
      <div>
        <p className="text-[28px] font-semibold leading-none tracking-[-0.02em] tabular-nums">
          {currency.format(remaining)}
        </p>
        <p className="mt-2 text-muted">{title}</p>
        <p className="text-xs text-secondary-ink">{dueText}</p>
      </div>
      <input type="hidden" name="id" value={id} />
      <div
        // O campo já formata "1.234,56"; aqui só se lê para mostrar quanto falta.
        onInput={(e) => setAmount(Number((e.target as HTMLInputElement).value.replace(/\D/g, "")) / 100)}
      >
        <label htmlFor={`pagar-${id}`} className={labelClass}>
          Valor pago
        </label>
        <CurrencyInput id={`pagar-${id}`} name="amount" required defaultValue={remaining} className="w-44" />
        <p aria-live="polite" className="mt-1.5 text-xs text-secondary-ink">
          {left > 0 && amount > 0
            ? `Ainda vão faltar ${currency.format(left)}. A conta continua em aberto.`
            : "Pagou só uma parte? Mude o valor."}
        </p>
      </div>
      <DateField label="Data do pagamento" name="paidOn" hint="É a data que aparece no Caixa e no DRE." />
    </FormPanel>
  );
}
