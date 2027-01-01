import type { NextRequest } from "next/server";
import { chargesEnabled, runDailyRoutine } from "@/lib/charges/daily";
import { secretMatches } from "@/lib/secret";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Rotina diária dos boletos: confere, emite e envia os e-mails. Fora do
 * matcher do proxy.ts de propósito: quem chama é o agendador da Vercel, que se
 * identifica com o CRON_SECRET.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secretMatches(request.headers.get("authorization"), secret && `Bearer ${secret}`)) {
    return new Response("Não autorizado.", { status: 401 });
  }
  if (!chargesEnabled()) return Response.json({ status: "desligada" });

  try {
    const report = await runDailyRoutine();
    return Response.json({
      status: "ok",
      emitidos: report.issued.length,
      confirmados: report.confirmed.length,
      pagos: report.paid.length,
      emails: report.sent,
      pendencias: report.problems.length,
      restantes: report.remaining,
    });
  } catch {
    // O motivo já foi para o log e para o alerta.
    return Response.json({ status: "erro" }, { status: 500 });
  }
}
