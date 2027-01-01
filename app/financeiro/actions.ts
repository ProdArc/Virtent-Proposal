"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { parseAddress, type Address } from "@/lib/address";
import { lookupCompany, type CompanyLookup } from "@/lib/cnpj-lookup";
import { bulkSetSegment, fillClientCompany } from "@/lib/financial";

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

/** Grava os dados conferidos, só em quem ainda não tem. */
export async function saveCompaniesAction(
  items: { id: string; address: Address; legalName: string }[]
): Promise<BulkActionResult & { saved?: number }> {
  const authError = await requireSession();
  if (authError) return { error: authError };

  let saved = 0;
  try {
    for (const item of items) {
      const address = parseAddress((field) => item.address[field]);
      if ("error" in address) return { error: address.error };
      if (await fillClientCompany(String(item.id), address.data, String(item.legalName).trim())) saved++;
    }
  } catch {
    return { error: "Não foi possível salvar todos os dados. Tente de novo." };
  } finally {
    revalidatePath("/financeiro", "layout");
  }
  return { saved };
}
