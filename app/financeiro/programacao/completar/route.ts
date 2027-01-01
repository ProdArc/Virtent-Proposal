import { requireSession } from "@/lib/auth";
import { completeClient, lacksCompanyData } from "@/lib/company-fill";
import { getFinancialClient } from "@/lib/financial";

export const dynamic = "force-dynamic";

/** Completa o cadastro de um cliente com os dados da Receita. `problem`: o que sobrou para uma pessoa. */
export async function POST(request: Request) {
  const authError = await requireSession();
  if (authError) return Response.json({ problem: authError }, { status: 401 });
  const { id } = (await request.json().catch(() => ({}))) as { id?: unknown };
  try {
    const client = typeof id === "string" && id ? await getFinancialClient(id) : null;
    if (!client) return Response.json({ problem: "Cliente não encontrado." }, { status: 404 });
    return Response.json({ problem: lacksCompanyData(client) ? await completeClient(client) : null });
  } catch {
    return Response.json({ problem: "Não foi possível salvar os dados da Receita." }, { status: 500 });
  }
}
