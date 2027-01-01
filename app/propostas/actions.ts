"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createProposal, deleteProposal } from "@/lib/proposals";

// Defesa em profundidade: o proxy.ts já protege /propostas/:path*, mas a doc do
// Next recomenda não confiar só nisso pra Server Actions.

export async function deleteProposalAction(formData: FormData): Promise<{ error?: string }> {
  const authError = await requireSession();
  if (authError) return { error: authError };

  const id = String(formData.get("id") || "");
  if (!id) return { error: "Proposta inválida." };

  try {
    await deleteProposal(id);
  } catch (err) {
    console.error(err);
    return { error: "Não foi possível excluir a proposta. Tente de novo." };
  }
  revalidatePath("/propostas");
  return {};
}

export async function createProposalAction(formData: FormData): Promise<{ error?: string; slug?: string }> {
  const authError = await requireSession();
  if (authError) return { error: authError };

  const clientName = String(formData.get("clientName") || "").trim();
  const consultantName = String(formData.get("consultantName") || "").trim();
  const date = String(formData.get("date") || "").trim();
  const validUntil = String(formData.get("validUntil") || "").trim();
  const monthlyPrice = String(formData.get("monthlyPrice") || "").trim();
  const setupPrice = String(formData.get("setupPrice") || "").trim();
  const includeCommission = String(formData.get("billingModel") || "") !== "fixa";

  if (!clientName || !consultantName || !date || !validUntil || !monthlyPrice || !setupPrice) {
    return { error: "Preencha todos os campos." };
  }

  try {
    const { slug } = await createProposal({
      clientName,
      consultantName,
      date,
      validUntil,
      monthlyPrice,
      setupPrice,
      includeCommission,
    });
    revalidatePath("/propostas");
    return { slug };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Erro desconhecido ao criar a proposta." };
  }
}
