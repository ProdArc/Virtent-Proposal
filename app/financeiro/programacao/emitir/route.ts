import { requireSession } from "@/lib/auth";
import { runChargesNow } from "@/lib/charges/run-now";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Rota, e não ação do formulário: uma ação em andamento seguraria a atualização da tela até o fim. */
export async function POST() {
  const authError = await requireSession();
  if (authError) return Response.json({ error: authError }, { status: 401 });
  return Response.json(await runChargesNow());
}
