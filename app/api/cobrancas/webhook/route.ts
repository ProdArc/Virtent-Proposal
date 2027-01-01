import { after, type NextRequest } from "next/server";
import { getChargeProvider } from "@/lib/charges";
import { sendAlert } from "@/lib/charges/alerts";
import { messageOf, processEvents } from "@/lib/charges/reconcile";
import { saveNotices } from "@/lib/charges/store";
import { secretMatches } from "@/lib/secret";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_BODY = 1_000_000;

/**
 * Aviso do banco de que uma cobrança mudou. Fora do matcher do proxy.ts de
 * propósito: quem chama é o banco, identificado pelo segredo na URL. Mesmo
 * com o segredo certo o conteúdo não é aceito como verdade: o aviso é
 * guardado, a resposta sai, e só então a cobrança é consultada no banco.
 */
export async function POST(request: NextRequest) {
  if (!secretMatches(request.nextUrl.searchParams.get("token"), process.env.COBRANCA_WEBHOOK_SECRET)) {
    return new Response("Não autorizado.", { status: 401 });
  }
  try {
    const provider = getChargeProvider();
    const body = await request.text();
    const notices = body.length <= MAX_BODY ? provider.readNotices(body) : null;
    if (!notices) return new Response("Formato inválido.", { status: 400 });
    const events = await saveNotices(notices);
    if (events.length) after(async () => sendAlert(await processEvents(events, { provider })));
    return new Response(null, { status: 204 });
  } catch (error) {
    // Com erro, o banco manda de novo mais tarde.
    console.error("[boletos] aviso não guardado:", messageOf(error));
    return new Response(null, { status: 500 });
  }
}
