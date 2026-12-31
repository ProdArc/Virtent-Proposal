"use client";

import { FormPanel } from "@/components/financeiro/FormPanel";
import type { PayableRow } from "@/lib/payables";
import { updatePayableAction } from "../actions";
import { PayableExtraFields, PayableMainFields } from "../PayableFields";

export function EditPayableButton({
  payable,
  supplierName,
  categoryName,
  suppliers,
  categories,
}: {
  payable: PayableRow;
  supplierName: string;
  categoryName: string;
  suppliers: string[];
  categories: string[];
}) {
  return (
    <FormPanel
      button="Editar dados"
      wide
      title="Editar conta"
      description={supplierName}
      submit="Salvar alterações"
      action={(data) => updatePayableAction({}, data)}
      success={() => "Alterações salvas"}
    >
      <input type="hidden" name="id" value={payable.id} />
      <PayableMainFields
        payable={payable}
        supplierName={supplierName}
        categoryName={categoryName}
        suppliers={suppliers}
        categories={categories}
      />
      <PayableExtraFields payable={payable} />
    </FormPanel>
  );
}
