"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus } from "@phosphor-icons/react";
import { ClientFields, DEFAULT_DUE_DAY, suggestFirstBillingDate } from "@/components/financeiro/ClientFields";
import { FormPanel } from "@/components/financeiro/FormPanel";
import { btnPrimary } from "@/components/financeiro/ui";
import { createFinancialClientAction } from "./actions";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

interface Plan {
  monthly: number;
  pct: string;
  meta: boolean;
  dueDay: number;
  first: string;
}

function readPlan(form: HTMLFormElement): Plan {
  const data = new FormData(form);
  const text = (name: string) => String(data.get(name) ?? "");
  return {
    monthly: data.has("billFixed") ? Number(text("monthlyValue").replace(/\D/g, "")) / 100 : 0,
    pct: data.has("billCommission") ? text("commissionPct").replace(".", ",") : "",
    meta: data.has("billMeta"),
    dueDay: Number(text("dueDay")),
    first: text("firstBillingDate"),
  };
}

const emptyPlan = (): Plan => ({
  monthly: 0,
  pct: "5",
  meta: false,
  dueDay: DEFAULT_DUE_DAY,
  first: suggestFirstBillingDate(DEFAULT_DUE_DAY),
});

/** O que vai ser cobrado, em uma frase, enquanto se preenche. */
function PlanSummary({ plan }: { plan: Plan }) {
  const parts = [
    plan.monthly > 0 && currency.format(plan.monthly),
    plan.pct && `${plan.pct}% da arrecadação`,
  ].filter(Boolean);
  return (
    <div aria-live="polite" className="rounded-2xl bg-brand-light p-4 text-[13px] text-ink">
      <p className="text-xs font-medium text-brand-ink">Como vai ficar</p>
      <p className="mt-1 text-[15px] font-semibold tracking-[-0.01em]">
        {parts.length > 0 ? `${parts.join(" + ")}, todo dia ${plan.dueDay}` : `Sem mensalidade, só repasse Meta`}
      </p>
      <p className="mt-0.5 text-xs text-muted">
        {parts.length > 0 && plan.first && `Primeiro vencimento em ${plan.first.split("-").reverse().join("/")}. `}
        {parts.length > 0 && plan.meta && "O repasse Meta sai em um boleto separado."}
      </p>
    </div>
  );
}

export function NewClientButton({ segmentSuggestions }: { segmentSuggestions: string[] }) {
  const router = useRouter();
  const [plan, setPlan] = useState<Plan>(emptyPlan);

  return (
    <FormPanel
      button={
        <>
          <Plus size={15} weight="bold" aria-hidden="true" />
          Novo cliente
        </>
      }
      buttonClass={btnPrimary}
      wide
      title="Novo cliente"
      description="As cobranças de cada mês são geradas sozinhas a partir destes dados."
      submit="Criar cliente"
      submitting="Criando..."
      action={async (data) => {
        const result = await createFinancialClientAction(data);
        if (result.id) router.push(`/financeiro/${result.id}`);
        return result;
      }}
      success={() => "Cliente criado"}
      onOpen={() => setPlan(emptyPlan())}
    >
      <div
        className="space-y-6"
        onInput={(e) => {
          const form = e.currentTarget.closest("form");
          // Espera o React aplicar o que este campo muda nos outros (o dia muda a primeira data).
          if (form) window.setTimeout(() => setPlan(readPlan(form)));
        }}
      >
        <ClientFields segmentSuggestions={segmentSuggestions} />
        <PlanSummary plan={plan} />
      </div>
    </FormPanel>
  );
}
