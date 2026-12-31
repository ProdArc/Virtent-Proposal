"use client";

import { useActionState } from "react";
import { ConfirmButton } from "@/app/financeiro/[id]/ConfirmButton";
import { DateField } from "@/components/financeiro/DateField";
import { FormPanel } from "@/components/financeiro/FormPanel";
import { AmountSummary } from "@/components/financeiro/RegisterPaymentButton";
import { btnGhost, CardHeader, Panel } from "@/components/financeiro/ui";
import type { ManualReceivableRow } from "@/lib/manual-receivables";
import { cancelManualReceivableAction, receiveManualReceivableAction, type FormState } from "./actions";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dateFmt = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("pt-BR");
const initial: FormState = {};

function ReceiveButton({ item }: { item: ManualReceivableRow }) {
  const amount = Number(item.amount);
  return (
    <FormPanel
      button="Registrar recebimento"
      title="Registrar recebimento"
      description={item.counterpart}
      submit={`Registrar ${currency.format(amount)}`}
      submitting="Registrando..."
      action={(data) => receiveManualReceivableAction({}, data)}
      success={() => `Recebimento de ${currency.format(amount)} registrado`}
    >
      <AmountSummary amount={amount} what={item.description} due={`Vencimento ${dateFmt(item.due_date)}`} />
      <input type="hidden" name="id" value={item.id} />
      <DateField label="Data em que o dinheiro caiu" hint="Dá para estornar depois, no Extrato." />
    </FormPanel>
  );
}

function CancelButton({ item }: { item: ManualReceivableRow }) {
  const [state, formAction] = useActionState(cancelManualReceivableAction, initial);
  return (
    <form action={formAction}>
      <input type="hidden" name="id" value={item.id} />
      <ConfirmButton
        confirmText={`Cancelar a pendência de ${currency.format(Number(item.amount))}? "${item.description}" sai do que falta receber. O saldo do Caixa não muda.`}
        className={btnGhost}
      >
        Cancelar pendência
      </ConfirmButton>
      {state.error && (
        <p role="alert" className="mt-1 text-xs text-overdue-ink">
          {state.error}
        </p>
      )}
    </form>
  );
}

/** O que falta receber e não tem cadastro de cliente nem ciclo de cobrança. */
export function ManualReceivablesList({ items, today }: { items: ManualReceivableRow[]; today: string }) {
  if (items.length === 0) return null;
  const total = items.reduce((s, r) => s + Number(r.amount), 0);

  return (
    <Panel className="mb-4">
      <CardHeader
        title="Pendências avulsas"
        description={`${items.length} ${items.length === 1 ? "pendência" : "pendências"} · ${currency.format(total)} a receber`}
      />
      <ul className="space-y-3">
        {items.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="min-w-0 flex-1 basis-56">
              <p className="text-ink">{r.description}</p>
              <p className="text-xs text-secondary-ink">
                {r.counterpart && <>{r.counterpart} · </>}
                {r.due_date < today ? (
                  <span className="text-overdue-ink">Venceu em {dateFmt(r.due_date)}</span>
                ) : (
                  <>Vence em {dateFmt(r.due_date)}</>
                )}
              </p>
            </div>
            <p className="font-medium tabular-nums text-ink">{currency.format(Number(r.amount))}</p>
            <div className="flex items-center gap-1">
              <ReceiveButton item={r} />
              <CancelButton item={r} />
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
