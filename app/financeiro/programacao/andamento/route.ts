import { requireSession } from "@/lib/auth";
import { loadActivity } from "@/lib/charges/activity";

export const dynamic = "force-dynamic";

/** O que a emissão está fazendo agora: a tela consulta de tempos em tempos. */
export async function GET() {
  if (await requireSession()) return new Response(null, { status: 401 });
  try {
    return Response.json(await loadActivity());
  } catch (error) {
    console.error("[programacao]", error instanceof Error ? error.message : "erro desconhecido");
    return new Response(null, { status: 500 });
  }
}
