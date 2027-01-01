"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { parseAddress, type Address } from "@/lib/address";
import { lookupAddressByCnpj, type AddressLookup } from "@/lib/cnpj-lookup";
import { bulkSetSegment, fillClientAddress } from "@/lib/financial";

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

/** Endereço da Receita para conferência. Não grava nada. */
export async function lookupAddressAction(cnpj: string): Promise<AddressLookup> {
  const authError = await requireSession();
  if (authError) return { error: authError };
  return lookupAddressByCnpj(String(cnpj));
}

/** Grava os endereços conferidos, só em quem ainda não tem. */
export async function saveAddressesAction(
  items: { id: string; address: Address }[]
): Promise<BulkActionResult & { saved?: number }> {
  const authError = await requireSession();
  if (authError) return { error: authError };

  let saved = 0;
  try {
    for (const item of items) {
      const address = parseAddress((field) => item.address[field]);
      if ("error" in address) return { error: address.error };
      if (await fillClientAddress(String(item.id), address.data)) saved++;
    }
  } catch {
    return { error: "Não foi possível salvar todos os endereços. Tente de novo." };
  } finally {
    revalidatePath("/financeiro", "layout");
  }
  return { saved };
}
