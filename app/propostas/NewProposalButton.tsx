"use client";

import { useState } from "react";
import { ArrowSquareOut, Plus } from "@phosphor-icons/react";
import { CenterDialog } from "@/components/financeiro/Dialog";
import { FormPanel } from "@/components/financeiro/FormPanel";
import { Segmented } from "@/components/financeiro/Segmented";
import { btnPrimary, btnSecondary, inputClass, labelClass } from "@/components/financeiro/ui";
import { createProposalAction } from "./actions";
import { copyProposalLink, proposalLink } from "./links";

type BillingModel = "comissao" | "fixa";

function Field({
  name,
  label,
  placeholder,
}: {
  name: string;
  label: string;
  placeholder: string;
}) {
  return (
    <div>
      <label htmlFor={name} className={labelClass}>
        {label}
      </label>
      <input id={name} name={name} type="text" required placeholder={placeholder} className={inputClass} />
    </div>
  );
}

export function NewProposalButton() {
  const [billingModel, setBillingModel] = useState<BillingModel>("comissao");
  const [created, setCreated] = useState({ open: false, slug: "" });

  return (
    <>
      <FormPanel
        button={
          <>
            <Plus size={15} weight="bold" aria-hidden="true" />
            Nova proposta
          </>
        }
        buttonClass={btnPrimary}
        title="Nova proposta"
        description="Preencha só o que muda de um cliente para outro. O resto segue o modelo padrão."
        submit="Criar proposta"
        submitting="Criando..."
        action={async (data) => {
          const { error, slug } = await createProposalAction(data);
          // Espera o painel sair: o segundo clique de um clique duplo cairia no fundo e fecharia o diálogo.
          if (slug) window.setTimeout(() => setCreated({ open: true, slug }), 400);
          return { error };
        }}
        success={() => "Proposta criada"}
        onOpen={() => setBillingModel("comissao")}
      >
        <Field name="clientName" label="Nome do cliente" placeholder="Cartão de TODOS - Campinas Sudoeste" />
        <Field name="consultantName" label="Consultor responsável" placeholder="Eduardo Vaz" />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field name="date" label="Data da proposta" placeholder="20 de junho de 2026" />
          <Field name="validUntil" label="Válida até" placeholder="20 de julho de 2026" />
        </div>
        <Segmented<BillingModel>
          legend="Cobrança"
          name="billingModel"
          options={[
            ["comissao", "Mensalidade + comissão"],
            ["fixa", "Só mensalidade"],
          ]}
          value={billingModel}
          onChange={setBillingModel}
        />
        <div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field name="monthlyPrice" label="Mensalidade" placeholder="R$ 2.200" />
            <Field name="setupPrice" label="Implantação" placeholder="R$ 999,90" />
          </div>
          <p className="mt-2 text-xs text-secondary-ink">
            Os valores aparecem na proposta do jeito que você escrever, então inclua o R$.
          </p>
        </div>
      </FormPanel>

      <CenterDialog
        open={created.open}
        onClose={() => setCreated((c) => ({ ...c, open: false }))}
        title="Proposta criada"
      >
        {created.slug && (
          <>
            <p className="text-muted">Este é o link para enviar ao cliente:</p>
            <p className="mt-3 select-all break-all rounded-xl bg-raised px-3 py-2.5 text-[13px] text-ink">
              {proposalLink(created.slug)}
            </p>
            {!process.env.NEXT_PUBLIC_SITE_URL && (
              <p className="mt-3 rounded-lg bg-pending-bg px-3 py-2 text-xs text-pending-ink">
                O endereço do site não está configurado, então o link usa o desta aba. Confira se ele abre
                sem login antes de enviar.
              </p>
            )}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <a
                href={proposalLink(created.slug)}
                target="_blank"
                rel="noopener noreferrer"
                className={btnSecondary}
              >
                <ArrowSquareOut size={15} aria-hidden="true" />
                Abrir proposta
              </a>
              <button type="button" className={btnPrimary} onClick={() => copyProposalLink(created.slug)}>
                Copiar link
              </button>
            </div>
          </>
        )}
      </CenterDialog>
    </>
  );
}
