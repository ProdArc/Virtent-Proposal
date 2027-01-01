"use client";

import { ActionForm } from "@/components/financeiro/ActionForm";
import Link from "next/link";
import { useId, type ReactNode } from "react";
import { ConfirmButton } from "@/app/financeiro/[id]/ConfirmButton";
import { FormPanel } from "@/components/financeiro/FormPanel";
import { btnGhost, btnSecondary, inputClass, labelClass } from "@/components/financeiro/ui";
import { DocumentInput, PhoneInput } from "@/components/ui/MaskedInput";
import type { SupplierRow } from "@/lib/payables";
import { deleteSupplierAction, saveSupplierAction } from "../actions";

/** Sem `supplier` cadastra; com ele edita e mostra as outras ações. */
export function SupplierButton({
  supplier,
  payableCount = 0,
  button,
  buttonClass,
}: {
  supplier?: SupplierRow;
  payableCount?: number;
  button: ReactNode;
  buttonClass?: string;
}) {
  const id = useId();
  return (
    <FormPanel
      button={button}
      buttonClass={buttonClass}
      title={supplier ? "Editar fornecedor" : "Novo fornecedor"}
      description={supplier?.name}
      submit={supplier ? "Salvar alterações" : "Cadastrar fornecedor"}
      action={(data) => saveSupplierAction({}, data)}
      success={() => (supplier ? "Alterações salvas" : "Fornecedor cadastrado")}
      after={
        supplier && (
          <div className="mt-8 space-y-3">
            {payableCount > 0 ? (
              <>
                <Link href={`/financeiro/pagar?supplier=${supplier.id}`} className={btnSecondary}>
                  Ver {payableCount === 1 ? "a conta" : `as ${payableCount} contas`}
                </Link>
                <p className="text-xs text-secondary-ink">
                  Só dá para excluir um fornecedor sem contas lançadas.
                </p>
              </>
            ) : (
              <ActionForm action={deleteSupplierAction} done="Fornecedor excluído">
                <input type="hidden" name="id" value={supplier.id} />
                <ConfirmButton
                  confirmText={`Excluir ${supplier.name}? Não dá para desfazer.`}
                  className={`${btnGhost} text-overdue-ink hover:text-overdue-ink`}
                >
                  Excluir fornecedor
                </ConfirmButton>
              </ActionForm>
            )}
          </div>
        )
      }
    >
      {supplier && <input type="hidden" name="id" value={supplier.id} />}
      <div>
        <label htmlFor={`${id}-nome`} className={labelClass}>
          Nome ou razão social
        </label>
        <input id={`${id}-nome`} name="name" required defaultValue={supplier?.name} className={inputClass} />
      </div>
      <div>
        <label htmlFor={`${id}-doc`} className={labelClass}>
          CNPJ ou CPF
        </label>
        <DocumentInput id={`${id}-doc`} name="document" defaultValue={supplier?.document} className={inputClass} />
      </div>
      <div>
        <label htmlFor={`${id}-tel`} className={labelClass}>
          Telefone
        </label>
        <PhoneInput id={`${id}-tel`} name="phone" defaultValue={supplier?.phone} className={inputClass} />
      </div>
      <div>
        <label htmlFor={`${id}-email`} className={labelClass}>
          E-mail
        </label>
        <input
          id={`${id}-email`}
          name="email"
          type="email"
          defaultValue={supplier?.email ?? ""}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={`${id}-obs`} className={labelClass}>
          Observações
        </label>
        <textarea
          id={`${id}-obs`}
          name="notes"
          rows={3}
          defaultValue={supplier?.notes ?? ""}
          className={`${inputClass} py-2`}
        />
      </div>
    </FormPanel>
  );
}
