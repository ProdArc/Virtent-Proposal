"use client";

import { CircleNotch } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "./Toast";

export interface FillTarget {
  id: string;
  name: string;
  cnpj: string;
}

const failKey = (t: FillTarget) => `receita:${t.id}:${t.cnpj}`;

// Navegador com armazenamento bloqueado: só perde a memória do que já falhou.
function storage<T>(read: (store: Storage) => T): T | null {
  try {
    return read(sessionStorage);
  } catch {
    return null;
  }
}

/**
 * Completa sozinho, com os dados da Receita, os cadastros que não têm razão
 * social ou endereço. Um por vez, porque é um serviço público. O que falhou
 * não é repetido na mesma visita, a não ser que alguém peça.
 */
export function CompanyFill({ targets, className = "" }: { targets: FillTarget[]; className?: string }) {
  const router = useRouter();
  // A lista da página muda a cada atualização da tela: vale a de quando ela abriu.
  const [queue, setQueue] = useState(targets);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [failed, setFailed] = useState<(FillTarget & { problem: string })[]>([]);

  useEffect(() => {
    let left = false;
    (async () => {
      const known = queue.map((target) => ({ ...target, problem: storage((s) => s.getItem(failKey(target))) }));
      const problems = known.filter((t): t is FillTarget & { problem: string } => t.problem !== null);
      const pending = known.filter((t) => t.problem === null);
      let saved = 0;
      for (const [i, target] of pending.entries()) {
        if (left) return;
        setProgress({ current: i + 1, total: pending.length });
        let problem: string | null;
        try {
          const response = await fetch("/financeiro/programacao/completar", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: target.id }),
          });
          problem = ((await response.json()) as { problem: string | null }).problem;
          if (problem) storage((s) => s.setItem(failKey(target), problem!));
        } catch {
          problem = "A consulta falhou.";
        }
        if (problem) problems.push({ ...target, problem });
        else saved++;
      }
      if (left) return;
      setProgress(null);
      setFailed(problems);
      if (saved > 0) {
        toast(saved === 1 ? "1 cadastro completado com os dados da Receita" : `${saved} cadastros completados com os dados da Receita`);
        router.refresh();
      }
    })();
    return () => {
      left = true;
    };
  }, [queue, router]);

  function retry() {
    failed.forEach((target) => storage((s) => s.removeItem(failKey(target))));
    setQueue(failed);
    setFailed([]);
  }

  if (!progress && failed.length === 0) return null;
  return (
    <div className={className}>
      {progress ? (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-onboarding-bg px-3 py-2 text-xs text-onboarding-ink">
          <CircleNotch size={13} weight="bold" aria-hidden="true" className="shrink-0 motion-safe:animate-spin" />
          Buscando razão social e endereço na Receita: {progress.current} de {progress.total}
        </p>
      ) : (
        <details className="rounded-lg bg-pending-bg px-3 py-2 text-xs text-pending-ink">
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
          <button
            type="button"
            onClick={retry}
            className="mt-2 cursor-pointer rounded font-medium underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 pointer-coarse:h-11"
          >
            Buscar de novo
          </button>
        </details>
      )}
    </div>
  );
}
