"use client";

import { ActionForm } from "@/components/financeiro/ActionForm";
import Link from "next/link";
import { useId, type ReactNode } from "react";
import { FormPanel } from "@/components/financeiro/FormPanel";
import { btnGhost, btnSecondary, inputClass, labelClass } from "@/components/financeiro/ui";
import { SubmitButton } from "@/components/ui/SubmitButton";
import type { CategoryRow } from "@/lib/payables";
import { archiveCategoryAction, mergeCategoryAction, saveCategoryAction } from "../actions";

/** Sem `category` cadastra; com ela edita e mostra as outras ações. */
export function CategoryButton({
  category,
  payableCount = 0,
  others = [],
  button,
  buttonClass,
}: {
  category?: CategoryRow;
  payableCount?: number;
  /** Categorias que podem receber as contas desta. */
  others?: { id: string; name: string }[];
  button: ReactNode;
  buttonClass?: string;
}) {
  const id = useId();
  return (
    <FormPanel
      button={button}
      buttonClass={buttonClass}
      title={category ? "Editar categoria" : "Nova categoria"}
      description={category?.name}
      submit={category ? "Salvar alterações" : "Cadastrar categoria"}
      action={(data) => saveCategoryAction({}, data)}
      success={() => (category ? "Alterações salvas" : "Categoria cadastrada")}
      after={
        category && (
          <div className="mt-8 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {payableCount > 0 && (
                <Link href={`/financeiro/pagar?category=${category.id}`} className={btnSecondary}>
                  Ver {payableCount === 1 ? "a conta" : `as ${payableCount} contas`}
                </Link>
              )}
              {payableCount > 0 && others.length > 0 && <MergeButton from={category} others={others} />}
              <ActionForm action={archiveCategoryAction} done="Categoria arquivada">
                <input type="hidden" name="id" value={category.id} />
                <input type="hidden" name="archived" value="true" />
                <SubmitButton pendingLabel="Arquivando..." className={btnGhost}>
                  Arquivar
                </SubmitButton>
              </ActionForm>
            </div>
            <p className="text-xs text-secondary-ink">
              Arquivada, ela some das opções de conta nova. As contas já lançadas não mudam.
            </p>
          </div>
        )
      }
    >
      {category && <input type="hidden" name="id" value={category.id} />}
      <div>
        <label htmlFor={`${id}-nome`} className={labelClass}>
          Nome
        </label>
        <input id={`${id}-nome`} name="name" required defaultValue={category?.name} className={inputClass} />
      </div>
      <div>
        <label htmlFor={`${id}-cor`} className={labelClass}>
          Cor
        </label>
        <input
          id={`${id}-cor`}
          name="color"
          type="color"
          defaultValue={category?.color ?? "#71717A"}
          className="h-[34px] w-16 cursor-pointer rounded-lg border border-border bg-card p-1 pointer-coarse:h-11"
        />
      </div>
    </FormPanel>
  );
}

function MergeButton({ from, others }: { from: CategoryRow; others: { id: string; name: string }[] }) {
  const id = useId();
  return (
    <FormPanel
      button="Juntar com outra"
      title="Juntar categorias"
      description={from.name}
      submit="Juntar e arquivar"
      submitting="Juntando..."
      action={async (data) => {
        await mergeCategoryAction(data);
        return {};
      }}
      success={() => "Categorias juntadas"}
    >
      <input type="hidden" name="fromId" value={from.id} />
      <div>
        <label htmlFor={`${id}-destino`} className={labelClass}>
          Passar as contas para
        </label>
        <select id={`${id}-destino`} name="toId" required defaultValue="" className={inputClass}>
          <option value="" disabled>
            Escolha a categoria
          </option>
          {others.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
        <p className="mt-1.5 text-xs text-secondary-ink">
          Todas as contas de {from.name} mudam para a categoria escolhida, e {from.name} é arquivada.
        </p>
      </div>
    </FormPanel>
  );
}
