import type { NextRequest } from "next/server";
import { getChargeProvider } from "@/lib/charges";
import { runDailyCharges } from "@/lib/charges/routine";
import { secretMatches } from "@/lib/secret";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Para de começar cobrança nova um minuto antes do limite da Vercel.
const WORK_MS = 240_000;

/**
 * Rotina diária dos boletos: confere e emite. Fora do matcher do proxy.ts de propósito: quem
 * chama é o agendador da Vercel, que se identifica com o CRON_SECRET.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secretMatches(request.headers.get("authorization"), secret && `Bearer ${secret}`)) {
    return new Response("Não autorizado.", { status: 401 });
  }
  if (process.env.BOLETOS_ATIVOS !== "sim") return Response.json({ status: "desligada" });

  try {
    const report = await runDailyCharges({ provider: getChargeProvider(), deadline: Date.now() + WORK_MS });
    if (report.problems.length) console.warn("[boletos] pendências:", report.problems);
    return Response.json({
      status: "ok",
      emitidos: report.issued.length,
      confirmados: report.confirmed.length,
      pagos: report.paid.length,
      pendencias: report.problems.length,
      restantes: report.remaining,
    });
  } catch (error) {
    console.error("[boletos] a rotina parou:", error instanceof Error ? error.message : "erro desconhecido");
    return Response.json({ status: "erro" }, { status: 500 });
  }
}
