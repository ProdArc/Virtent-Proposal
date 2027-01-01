"use client";

import { Check, CircleNotch, PaperPlaneTilt, X } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CenterDialog } from "@/components/financeiro/Dialog";
import { toast } from "@/components/financeiro/Toast";
import { btnPrimary, btnSecondary, Panel } from "@/components/financeiro/ui";
import type { Activity, ActivityEntry } from "@/lib/charges/activity";
import type { RunResult } from "@/lib/charges/run-now";

const BUSY_MS = 2_500;
const IDLE_MS = 20_000;
/** Parado há mais que isso não é "agora": deixa de acelerar a consulta. */
const FRESH_MS = 10 * 60_000;
const SHORT_LIST = 5;

const timeZone = "America/Sao_Paulo";
const clock = new Intl.DateTimeFormat("pt-BR", { timeZone, hour: "2-digit", minute: "2-digit" });
const dayClock = new Intl.DateTimeFormat("pt-BR", { timeZone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("sv-SE", { timeZone });
const when = (at: string, today: string) =>
  day.format(new Date(at)) === today ? clock.format(new Date(at)) : dayClock.format(new Date(at)).replace(",", "");

const signature = ({ running, recent }: Activity) => [...running, ...recent].map((e) => `${e.id}@${e.state}`).join();

export interface Ready {
  /** "6 boletos com Pix" */
  lines: string[];
  clients: string[];
  /** Ligados que vão parar no caminho, e por quê. */
  stuck: { name: string; reason: string }[];
}

interface Target {
  id: string;
  name: string;
  cnpj: string;
}

interface Props {
  initial: Activity;
  today: string;
  ready: Ready;
  enabledCount: number;
  /** A emissão está ligada e configurada. */
  canRun: boolean;
  live: boolean;
  schedule: string;
  /** Cadastros a completar com os dados da Receita. */
  incomplete: Target[];
}

const ICON = {
  running: { Icon: CircleNotch, className: "bg-onboarding-bg text-onboarding-ink" },
  done: { Icon: Check, className: "bg-paid-bg text-paid-ink" },
  failed: { Icon: X, className: "bg-overdue-solid text-white" },
};

function Entry({ entry, today }: { entry: ActivityEntry; today: string }) {
  const { Icon, className } = ICON[entry.state];
  return (
    <li className="relative flex gap-3 pb-3 last:pb-0 [&:not(:last-child)]:before:absolute [&:not(:last-child)]:before:bottom-0 [&:not(:last-child)]:before:left-[11px] [&:not(:last-child)]:before:top-6 [&:not(:last-child)]:before:w-px [&:not(:last-child)]:before:bg-line">
      <span aria-hidden="true" className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${className}`}>
        <Icon size={12} weight="bold" className={entry.state === "running" ? "motion-safe:animate-spin" : ""} />
      </span>
      <span className="min-w-0 flex-1 pt-0.5 text-[13px]">
        <span className={entry.state === "failed" ? "font-medium text-overdue-ink" : "text-ink"}>{entry.text}</span>{" "}
        {entry.clientId ? (
          <Link
            href={`/financeiro/${entry.clientId}`}
            className="rounded text-secondary-ink hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
          >
            {entry.clientName}
          </Link>
        ) : (
          <span className="text-secondary-ink">{entry.clientName}</span>
        )}
        {entry.detail && <span className="block text-xs text-overdue-ink [overflow-wrap:anywhere]">{entry.detail}</span>}
      </span>
      <time dateTime={entry.at} suppressHydrationWarning className="shrink-0 pt-0.5 text-xs tabular-nums text-secondary-ink">
        {entry.state === "running" ? "agora" : when(entry.at, today)}
      </time>
    </li>
  );
}

const failKey = (t: Target) => `receita:${t.id}:${t.cnpj}`;
// Navegador com armazenamento bloqueado: só perde a memória do que já falhou.
function remember(key: string, value?: string): string | null {
  try {
    if (value === undefined) return sessionStorage.getItem(key);
    sessionStorage.setItem(key, value);
  } catch {}
  return null;
}

/** Busca na Receita, um por vez, o que falta nos cadastros. O que falhou não é repetido na mesma visita. */
function useCompanyFill(targets: Target[], refresh: () => void) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState<{ name: string; id: string; problem: string }[]>([]);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const problems: { name: string; id: string; problem: string }[] = [];
      const pending: Target[] = [];
      for (const target of targets) {
        const before = remember(failKey(target));
        if (before) problems.push({ ...target, problem: before });
        else pending.push(target);
      }
      let saved = 0;
      for (const [i, target] of pending.entries()) {
        setProgress({ done: i, total: pending.length });
        try {
          const response = await fetch("/financeiro/programacao/completar", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: target.id }),
          });
          const { problem } = (await response.json()) as { problem: string | null };
          if (problem) {
            problems.push({ ...target, problem });
            remember(failKey(target), problem);
          } else saved++;
        } catch {
          problems.push({ ...target, problem: "A consulta falhou." });
        }
      }
      setProgress(null);
      setFailed(problems);
      if (saved > 0) {
        toast(saved === 1 ? "1 cadastro completado com os dados da Receita" : `${saved} cadastros completados com os dados da Receita`);
        refresh();
      }
    })();
  }, [targets, refresh]);

  return { progress, failed };
}

/** O que está saindo agora, o que acabou de sair, e o botão que manda sair. */
export function LivePanel({ initial, today, ready, enabledCount, canRun, live, schedule, incomplete }: Props) {
  const router = useRouter();
  const [activity, setActivity] = useState(initial);
  const [asking, setAsking] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const [showAll, setShowAll] = useState(false);
  const last = useRef(signature(initial));
  const refresh = useCallback(() => router.refresh(), [router]);
  const { progress, failed } = useCompanyFill(incomplete, refresh);

  const [active, setActive] = useState(false);
  const busy = running || active;

  const poll = useCallback(async () => {
    try {
      const response = await fetch("/financeiro/programacao/andamento", { cache: "no-store" });
      if (!response.ok) return;
      const next = (await response.json()) as Activity;
      setActivity(next);
      setActive(next.running.some((e) => Date.now() - Date.parse(e.at) < FRESH_MS));
      const now = signature(next);
      if (now !== last.current) {
        last.current = now;
        refresh();
      }
    } catch {
      // Sem internet, vale o que já está na tela.
    }
  }, [refresh]);

  useEffect(() => {
    let timer: number;
    let stopped = false;
    const loop = async () => {
      if (document.visibilityState === "visible") await poll();
      if (!stopped) timer = window.setTimeout(loop, busy ? BUSY_MS : IDLE_MS);
    };
    timer = window.setTimeout(loop, busy ? 600 : IDLE_MS);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [busy, poll]);

  async function run() {
    setAsking(false);
    setRunning(true);
    setResult(null);
    let answer: RunResult;
    try {
      const response = await fetch("/financeiro/programacao/emitir", { method: "POST" });
      answer = (await response.json()) as RunResult;
    } catch {
      answer = { error: "Não deu para confirmar o resultado. A emissão pode continuar: acompanhe por aqui antes de tentar de novo." };
    }
    setResult(answer);
    await poll();
    setRunning(false);
    refresh();
  }

  const entries = [...activity.running, ...activity.recent];
  const shown = showAll ? entries : entries.slice(0, Math.max(SHORT_LIST, activity.running.length));
  const hasReady = ready.lines.length > 0;
  const status = running
    ? activity.running.length > 0 ? "Emitindo e enviando agora" : "Conferindo com o banco"
    : active
      ? "Em andamento"
      : enabledCount === 0
        ? "Parado: nenhum cliente ligado"
        : hasReady ? "Pronto para sair" : "Nada para sair hoje";

  return (
    <Panel className="mb-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 role="status" className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.01em] text-ink">
            <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${busy ? "bg-brand motion-safe:animate-pulse" : "bg-subtle"}`} />
            {status}
          </h2>
          <p className="mt-0.5 text-xs text-secondary-ink">
            {hasReady && !running ? `${ready.lines.join(", ")}. ` : ""}
            {schedule}
          </p>
        </div>
        {canRun && enabledCount > 0 && (
          <button type="button" className={btnPrimary} disabled={running} onClick={() => setAsking(true)}>
            <PaperPlaneTilt size={15} aria-hidden="true" />
            {running ? "Trabalhando..." : hasReady ? "Emitir e enviar agora" : "Conferir agora"}
          </button>
        )}
      </div>

      {progress && (
        <p role="status" className="mt-3 flex items-center gap-2 rounded-lg bg-onboarding-bg px-3 py-2 text-xs text-onboarding-ink">
          <CircleNotch size={13} weight="bold" aria-hidden="true" className="motion-safe:animate-spin" />
          Buscando razão social e endereço na Receita: {progress.done + 1} de {progress.total}
        </p>
      )}
      {failed.length > 0 && (
        <details className="mt-3 rounded-lg bg-pending-bg px-3 py-2 text-xs text-pending-ink">
          <summary className="cursor-pointer font-medium">
            {failed.length === 1 ? "1 cadastro não foi completado sozinho" : `${failed.length} cadastros não foram completados sozinhos`}
          </summary>
          <ul className="mt-2 space-y-1">
            {failed.map((f) => (
              <li key={f.id}>
                <Link href={`/financeiro/${f.id}`} className="rounded underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50">
                  {f.name}
                </Link>
                : {f.problem}
              </li>
            ))}
          </ul>
        </details>
      )}

      {result && (
        <p
          role={"error" in result ? "alert" : "status"}
          className={`mt-3 rounded-lg px-3 py-2 text-xs ${"error" in result ? "bg-overdue-bg text-overdue-ink" : "bg-paid-bg text-paid-ink"}`}
        >
          {"error" in result ? result.error : result.message}
        </p>
      )}
      {result && "problems" in result && Boolean(result.problems?.length) && (
        <ul role="alert" className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-lg bg-pending-bg px-3 py-2 text-xs text-pending-ink">
          {result.problems?.map((problem) => <li key={problem}>{problem}</li>)}
        </ul>
      )}

      {shown.length > 0 && (
        <ol aria-label="Últimos acontecimentos" className={`mt-4 border-t border-hairline pt-4 ${showAll ? "max-h-80 overflow-y-auto" : ""}`}>
          {shown.map((entry) => (
            <Entry key={entry.id} entry={entry} today={today} />
          ))}
        </ol>
      )}
      {entries.length > shown.length || showAll ? (
        <button type="button" className={`${btnSecondary} mt-3`} onClick={() => setShowAll((all) => !all)}>
          {showAll ? "Mostrar menos" : `Mostrar mais ${entries.length - shown.length}`}
        </button>
      ) : null}

      <CenterDialog open={asking} onClose={() => setAsking(false)} title={hasReady ? "Emitir e enviar agora?" : "Conferir agora?"}>
        {hasReady ? (
          <>
            <p className="text-muted">
              {live ? "É de verdade: os boletos vão para o banco, as notas para o governo e os e-mails para os clientes." : "Tudo em ambiente de testes: nada chega aos clientes."}
            </p>
            <ul className="mt-3 list-disc space-y-0.5 pl-5 text-ink">
              {ready.lines.map((line) => <li key={line}>{line}</li>)}
            </ul>
            <p className="mt-3 max-h-28 overflow-y-auto text-xs text-secondary-ink">{ready.clients.join(", ")}</p>
          </>
        ) : (
          <p className="text-muted">Confere os pagamentos no banco e emite o que já puder sair.</p>
        )}
        {ready.stuck.length > 0 && (
          <div className="mt-3 rounded-lg bg-pending-bg px-3 py-2 text-xs text-pending-ink">
            <p className="font-medium">Vão parar no caminho:</p>
            <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto">
              {ready.stuck.map(({ name, reason }) => <li key={name}>{name}: {reason}</li>)}
            </ul>
          </div>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={() => setAsking(false)}>Voltar</button>
          <button type="button" className={btnPrimary} onClick={run}>{hasReady ? "Emitir e enviar" : "Conferir"}</button>
        </div>
      </CenterDialog>
    </Panel>
  );
}
