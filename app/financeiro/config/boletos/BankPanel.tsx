"use client";

import { useState, useTransition } from "react";
import { CenterDialog } from "@/components/financeiro/Dialog";
import { toast } from "@/components/financeiro/Toast";
import { btnPrimary, btnSecondary, CardHeader, Panel } from "@/components/financeiro/ui";
import { connectBankAction, runChargesAction, type BankActionResult } from "./actions";

/** Conexão com o banco e execução da rotina sem esperar o horário do dia. */
export function BankPanel({
  live,
  liveInvoices,
  enabledCount,
  daily,
}: {
  live: boolean;
  /** A rotina também emite a nota fiscal de verdade. */
  liveInvoices: boolean;
  enabledCount: number;
  /** O agendador está configurado. */
  daily: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const [running, setRunning] = useState<"connect" | "run" | null>(null);
  const [result, setResult] = useState<BankActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function start(kind: "connect" | "run", action: () => Promise<BankActionResult>) {
    setRunning(kind);
    setResult(null);
    startTransition(async () => {
      const answer = await action().catch(() => ({
        error: "Não deu para confirmar o resultado. Atualize a página antes de tentar de novo.",
      }));
      setResult(answer);
      setAsking(false);
      setRunning(null);
      if (!("error" in answer)) toast(answer.message);
    });
  }

  const who = `${enabledCount} ${enabledCount === 1 ? "cliente ligado" : "clientes ligados"}`;
  return (
    <Panel>
      <CardHeader
        title={live ? "Banco Inter" : "Banco Inter, ambiente de testes"}
        description={
          live
            ? daily
              ? "Boletos de verdade. A rotina confere, emite e envia os e-mails sozinha todo dia, entre 9h e 10h."
              : "Boletos de verdade. Sem horário diário: só sai quando alguém clica em Conferir e emitir agora."
            : "Nada daqui é cobrança de verdade, e nenhum e-mail chega aos clientes."
        }
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnPrimary} disabled={pending} onClick={() => setAsking(true)}>
          {running === "run" ? "Conferindo..." : "Conferir e emitir agora"}
        </button>
        <button type="button" className={btnSecondary} disabled={pending} onClick={() => start("connect", connectBankAction)}>
          {running === "connect" ? "Conectando..." : "Conectar avisos de pagamento"}
        </button>
      </div>
      {result && (
        <p
          role={"error" in result ? "alert" : "status"}
          className={`mt-3 rounded-lg px-3 py-2 text-xs ${"error" in result ? "bg-overdue-bg text-overdue-ink" : "bg-paid-bg text-paid-ink"}`}
        >
          {"error" in result ? result.error : result.message}
        </p>
      )}
      {result && "problems" in result && Boolean(result.problems?.length) && (
        <ul role="alert" className="mt-2 space-y-1 rounded-lg bg-pending-bg px-3 py-2 text-xs text-pending-ink">
          {result.problems?.map((problem) => <li key={problem}>{problem}</li>)}
        </ul>
      )}

      <CenterDialog open={asking} onClose={() => !pending && setAsking(false)} title="Conferir e emitir agora?">
        <p className="text-muted">
          {who}. Quem tem cobrança vencendo em até 10 dias e ainda está sem boleto recebe um
          {live ? ` boleto de verdade${liveInvoices ? " e uma nota fiscal de verdade, e o e-mail sai com os dois." : ", e o e-mail sai se a NFe estiver anexada."}` : " boleto de teste."} Quem já tem não recebe outro.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={btnSecondary} disabled={pending} onClick={() => setAsking(false)}>
            Voltar
          </button>
          <button type="button" className={btnPrimary} disabled={pending} onClick={() => start("run", runChargesAction)}>
            {pending ? "Aguarde..." : "Conferir e emitir"}
          </button>
        </div>
      </CenterDialog>
    </Panel>
  );
}
