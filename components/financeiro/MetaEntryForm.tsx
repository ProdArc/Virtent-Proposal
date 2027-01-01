"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { formatFee, parseIntegerInput } from "@/lib/billing-methods";
import { toast } from "./Toast";
import { btnPrimary, inputClass, labelClass } from "./ui";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const intFmt = new Intl.NumberFormat("pt-BR");
const round2 = (v: number) => Math.round(v * 100) / 100;
/** O campo de moeda trata o que é digitado como centavos, com ou sem a máscara já aplicada. */
const fromCents = (raw: string) => Number(raw.replace(/\D/g, "")) / 100;

/**
 * Lançamento do repasse Meta de um ciclo: disparos e custo do mês, com o total
 * da cobrança mudando enquanto se digita.
 */
export function MetaEntryForm({
  billingId,
  clientId,
  cycle,
  dispatches,
  cost,
  fee,
  action,
  buttonClass = btnPrimary,
}: {
  billingId: string;
  clientId: string;
  /** "dezembro de 2026" */
  cycle: string;
  dispatches: number;
  cost: number;
  fee: number;
  action: (data: FormData) => Promise<void>;
  /** Secundário quando o cartão já tem outro botão principal. */
  buttonClass?: string;
}) {
  const id = useId();
  const [typed, setTyped] = useState(dispatches > 0 ? intFmt.format(dispatches) : "");
  const [liveCost, setLiveCost] = useState(cost);
  const [pending, startTransition] = useTransition();

  const count = parseIntegerInput(typed) ?? 0;
  const feeTotal = round2(count * fee);
  const total = round2(liveCost + feeTotal);
  const changed = count !== dispatches || liveCost !== cost;

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!changed || pending) return;
    const data = new FormData(e.currentTarget);
    startTransition(async () => {
      try {
        await action(data);
        toast(`Repasse de ${cycle} salvo: ${currency.format(total)}`);
      } catch {
        toast("Não foi possível salvar. Tente de novo.", "error");
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex w-full flex-wrap items-end gap-x-3 gap-y-4">
      <input type="hidden" name="billingId" value={billingId} />
      <input type="hidden" name="clientId" value={clientId} />
      <div className="min-w-0 flex-[1_1_8rem] sm:max-w-40">
        <label htmlFor={`${id}-disparos`} className={labelClass}>
          Contatos disparados
        </label>
        <input
          id={`${id}-disparos`}
          name="metaDispatches"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={typed}
          onChange={(e) => {
            const n = parseIntegerInput(e.target.value);
            setTyped(n === null ? "" : intFmt.format(n));
          }}
          placeholder="Ex: 100.000"
          className={`${inputClass} tabular-nums`}
        />
      </div>
      <div
        className="min-w-0 flex-[1_1_8rem] sm:max-w-40"
        onInput={(e) => setLiveCost(fromCents((e.target as HTMLInputElement).value))}
      >
        <label htmlFor={`${id}-custo`} className={labelClass}>
          Custo da Meta no mês
        </label>
        <CurrencyInput id={`${id}-custo`} name="metaCost" defaultValue={cost} />
      </div>
      <div className="flex flex-[1_1_100%] items-end justify-between gap-4 sm:flex-1 sm:justify-end">
        <p className="min-w-0 text-xs text-secondary-ink sm:text-right" aria-live="polite">
          <span className="block text-[17px] font-semibold leading-tight tracking-[-0.01em] tabular-nums text-ink">
            {currency.format(total)}
          </span>
          {count > 0
            ? `${currency.format(liveCost)} + ${intFmt.format(count)} × ${formatFee(fee)}`
            : "total a cobrar"}
        </p>
        <button type="submit" disabled={!changed || pending} className={`${buttonClass} shrink-0`}>
          {pending ? "Salvando..." : "Salvar"}
        </button>
      </div>
    </form>
  );
}
