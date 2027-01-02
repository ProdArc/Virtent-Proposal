"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { lookupCompany, type CompanyLookup } from "@/lib/cnpj-lookup";
import { bulkSetSegment } from "@/lib/financial";

export interface BulkActionResult {
  error?: string;
}

/** Classifica o segmento de vários clientes de uma vez — chamada direto pelo client, sem passar por <form>. */
export async function bulkSetSegmentAction(
  clientIds: string[],
  segment: string
): Promise<BulkActionResult> {
  const authError = await requireSession();
  if (authError) return { error: authError };

  if (clientIds.length === 0) return { error: "Nenhum cliente selecionado." };
  const trimmed = segment.trim();
  if (!trimmed) return { error: "Informe o segmento a aplicar." };

  try {
    await bulkSetSegment(clientIds, trimmed);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Erro ao atualizar segmento." };
  }

  revalidatePath("/financeiro");
  return {};
}

/** Endereço e razão social da Receita para conferência. Não grava nada. */
export async function lookupCompanyAction(cnpj: string): Promise<CompanyLookup> {
  const authError = await requireSession();
  if (authError) return { error: authError };
  return lookupCompany(String(cnpj));
}

