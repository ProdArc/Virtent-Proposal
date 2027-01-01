"use client";

import { useId, useState, type ReactNode } from "react";
import type { FinancialClientRow } from "@/lib/financial";
import { CnpjInput } from "@/components/ui/CnpjInput";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { AddressFields } from "./AddressFields";
import { BillingMethodsFields } from "./BillingMethodsFields";
import { inputClass, labelClass } from "./ui";

const DUE_DAYS = Array.from({ length: 28 }, (_, i) => i + 1);
export const DEFAULT_DUE_DAY = 10;
const clampDay = (day: number) => Math.min(Math.max(day, 1), 28);

/** Sugestão inicial: pós-pago, então o 1º vencimento é 1 ciclo à frente do dia escolhido, nunca o mês corrente. */
export function suggestFirstBillingDate(dueDay: number): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + 1, clampDay(dueDay)).toISOString().slice(0, 10);
}

/**
 * Sugestão de 1º repasse Meta pra quem ainda não tem: o próximo vencimento a
 * partir de hoje. Ligar o repasse num cliente antigo não pode cair no
 * `first_billing_date`, senão gera repasse vazio pra todos os meses passados.
 */
function nextDueDateFromToday(dueDay: number): string {
  const now = new Date();
  const day = clampDay(dueDay);
  const thisMonth = new Date(Date.UTC(now.getFullYear(), now.getMonth(), day));
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const next =
    thisMonth.getTime() >= todayUtc ? thisMonth : new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, day));
  return next.toISOString().slice(0, 10);
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-3 text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</h3>
      {children}
    </section>
  );
}

/** Campos do cliente, iguais no cadastro e na edição. Sem `client`, é um cadastro novo. */
export function ClientFields({
  client,
  segmentSuggestions,
}: {
  client?: FinancialClientRow;
  segmentSuggestions: string[];
}) {
  const id = useId();
  const [dueDay, setDueDay] = useState(client?.due_day ?? DEFAULT_DUE_DAY);
  const [firstDate, setFirstDate] = useState(
    () => client?.first_billing_date ?? suggestFirstBillingDate(DEFAULT_DUE_DAY)
  );
  // No cadastro, a data acompanha o dia escolhido até alguém mexer nela.
  const [dateTouched, setDateTouched] = useState(Boolean(client));

  return (
    <div className="space-y-8">
      <Section title="Unidade">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor={`${id}-nome`} className={labelClass}>
              Nome da empresa
            </label>
            <input
              id={`${id}-nome`}
              name="name"
              type="text"
              required
              autoComplete="off"
              defaultValue={client?.name}
              placeholder="Cartão de TODOS - Campinas Sudoeste"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor={`${id}-cnpj`} className={labelClass}>
              CNPJ
            </label>
            <CnpjInput id={`${id}-cnpj`} name="cnpj" defaultValue={client?.cnpj} className={inputClass} />
          </div>
          <div>
            <label htmlFor={`${id}-segmento`} className={labelClass}>
              Segmento
            </label>
            <input
              id={`${id}-segmento`}
              name="segment"
              type="text"
              autoComplete="off"
              list={`${id}-segmentos`}
              defaultValue={client?.segment ?? ""}
              placeholder="Ex: Franquia, Clínica"
              className={inputClass}
            />
            <datalist id={`${id}-segmentos`}>
              {segmentSuggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor={`${id}-email`} className={labelClass}>
              E-mail da unidade
            </label>
            <input
              id={`${id}-email`}
              name="email"
              type="email"
              multiple
              autoComplete="off"
              defaultValue={client?.email ?? ""}
              placeholder="unidade@exemplo.com, financeiro@exemplo.com"
              aria-describedby={`${id}-email-dica`}
              className={inputClass}
            />
            <p id={`${id}-email-dica`} className="mt-1 text-xs text-secondary-ink">
              As cobranças vão para cá. Separe vários por vírgula.
            </p>
          </div>
        </div>
      </Section>

      <Section title="Dados para o boleto e a nota fiscal">
        <AddressFields client={client} />
      </Section>

      <Section title="Implantação">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`${id}-implantacao`} className={labelClass}>
              Valor de implantação
            </label>
            <CurrencyInput
              id={`${id}-implantacao`}
              name="setupValue"
              required
              showZero={Boolean(client)}
              defaultValue={client?.setup_value}
            />
          </div>
          <div>
            <label htmlFor={`${id}-implantacao-data`} className={labelClass}>
              Vencimento da implantação
            </label>
            <input
              id={`${id}-implantacao-data`}
              name="setupDueDate"
              type="date"
              defaultValue={client?.setup_due_date ?? ""}
              className={inputClass}
            />
          </div>
        </div>
      </Section>

      <Section title="Cobrança">
        <div className="space-y-4">
          <BillingMethodsFields
            defaults={
              client
                ? {
                    billFixed: client.bill_fixed,
                    billCommission: client.bill_commission,
                    billMeta: client.bill_meta,
                    monthlyValue: client.monthly_value,
                    commissionPct: client.commission_pct,
                    metaFeePerDispatch: client.meta_fee_per_dispatch,
                    metaFirstBillingDate: client.meta_first_billing_date ?? nextDueDateFromToday(client.due_day),
                  }
                : {
                    billFixed: true,
                    billCommission: true,
                    billMeta: false,
                    monthlyValue: 0,
                    commissionPct: 5,
                    metaFeePerDispatch: 0.005,
                    metaFirstBillingDate: null,
                  }
            }
            metaDateHint={
              !client
                ? "Vazio: junto com a 1ª mensalidade."
                : client.meta_first_billing_date
                  ? "Os ciclos de repasse começam nesta data."
                  : "Sugestão: próximo vencimento. Antes dele não é gerado repasse."
            }
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={`${id}-dia`} className={labelClass}>
                Dia de vencimento
              </label>
              <select
                id={`${id}-dia`}
                name="dueDay"
                required
                value={dueDay}
                onChange={(e) => {
                  const day = Number(e.target.value);
                  setDueDay(day);
                  if (!dateTouched) setFirstDate(suggestFirstBillingDate(day));
                }}
                className={inputClass}
              >
                {DUE_DAYS.map((day) => (
                  <option key={day} value={day}>
                    Todo dia {day}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${id}-primeira`} className={labelClass}>
                Primeira mensalidade
              </label>
              <input
                id={`${id}-primeira`}
                name="firstBillingDate"
                type="date"
                required
                value={firstDate}
                onChange={(e) => {
                  setDateTouched(true);
                  setFirstDate(e.target.value);
                }}
                aria-describedby={`${id}-primeira-dica`}
                className={inputClass}
              />
              <p id={`${id}-primeira-dica`} className="mt-1 text-xs text-secondary-ink">
                {client
                  ? "Só muda o 1º ciclo, antes de qualquer cobrança gerada."
                  : "Pós-pago: normalmente 1 mês depois do cadastro."}
              </p>
            </div>
          </div>
        </div>
      </Section>
    </div>
  );
}
