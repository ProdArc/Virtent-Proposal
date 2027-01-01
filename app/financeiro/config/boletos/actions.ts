"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { clearChargeProblem } from "@/lib/charges/store";

export async function clearChargeProblemAction(formData: FormData): Promise<void> {
  const authError = await requireSession();
  if (authError) throw new Error(authError);

  const id = String(formData.get("id") || "");
  if (!id) throw new Error("Boleto inválido.");
  await clearChargeProblem(id);
  revalidatePath("/financeiro", "layout");
}
