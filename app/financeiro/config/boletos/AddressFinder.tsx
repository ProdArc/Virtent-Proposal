"use client";

import { MagnifyingGlass } from "@phosphor-icons/react";
import { useState } from "react";
import { lookupCompanyAction, saveCompaniesAction } from "@/app/financeiro/actions";
import { toast } from "@/components/financeiro/Toast";
import { btnPrimary, btnSecondary, CardHeader, Panel } from "@/components/financeiro/ui";
import { formatPostalCode, type Address } from "@/lib/address";

interface Target {
  id: string;
  name: string;
  cnpj: string;
}

interface Found extends Target {
  address?: Address;
  legalName?: string;
  note?: string;
}

const addressLine = (a: Address) =>
  [
    [a.street, a.number].filter(Boolean).join(", "),
    a.complement,
    a.district,
    `${a.city}/${a.state}`,
    formatPostalCode(a.postalCode),
  ]
    .filter(Boolean)
    .join(" · ");

/** Busca o endereço e a razão social de quem não tem, mostra tudo para conferir e só então grava. */
export function AddressFinder({ clients }: { clients: Target[] }) {
  const [found, setFound] = useState<Found[]>([]);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [step, setStep] = useState<"idle" | "searching" | "review" | "saving">("idle");

  const chosen = found.filter((f) => f.address && !excluded.has(f.id));
  const count = `${clients.length} ${clients.length === 1 ? "cliente" : "clientes"}`;

  async function search() {
    setFound([]);
    setExcluded(new Set());
    setStep("searching");
    // Um por vez: é um serviço público e gratuito.
    for (const client of clients) {
      const result = await lookupCompanyAction(client.cnpj).catch(() => ({ error: "A consulta falhou." }));
      const item = "error" in result ? { note: result.error } : { address: result.address, legalName: result.legalName, note: result.warning };
      setFound((current) => [...current, { ...client, ...item }]);
    }
    setStep("review");
  }

  async function save() {
    setStep("saving");
    const items = chosen.map(({ id, address, legalName }) => ({ id, address: address!, legalName: legalName ?? "" }));
    const result: Awaited<ReturnType<typeof saveCompaniesAction>> = await saveCompaniesAction(items).catch(() => ({
      error: "Não foi possível salvar. Tente de novo.",
    }));
    if (result.error) {
      toast(result.error, "error");
      setStep("review");
      return;
    }
    toast(result.saved === 1 ? "1 cadastro completado" : `${result.saved} cadastros completados`);
    setFound([]);
    setStep("idle");
  }

  function toggle(id: string) {
    setExcluded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  return (
    <Panel>
      <CardHeader
        title={`Buscar os dados de ${count} na Receita`}
        description="Endereço e razão social, pela BrasilAPI, um serviço público. Só o CNPJ é enviado, e nada é salvo antes de você conferir. O que já está cadastrado não muda."
      />

      {found.length > 0 && (
        <ul className="mb-4 divide-y divide-hairline border-y border-hairline">
          {found.map((f) => (
            <li key={f.id}>
              <label className="flex items-start gap-3 py-2.5">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 shrink-0 accent-brand"
                  checked={Boolean(f.address) && !excluded.has(f.id)}
                  disabled={!f.address || step !== "review"}
                  onChange={() => toggle(f.id)}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-ink">{f.name}</span>
                  {f.legalName && <span className="block text-xs text-ink">{f.legalName}</span>}
                  {f.address && <span className="block text-xs text-secondary-ink">{addressLine(f.address)}</span>}
                  {f.note && <span className="block text-xs font-medium text-overdue-ink">{f.note}</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {step === "review" || step === "saving" ? (
          <>
            <button
              type="button"
              className={btnPrimary}
              disabled={step === "saving" || chosen.length === 0}
              onClick={save}
            >
              {step === "saving"
                ? "Salvando..."
                : chosen.length === 1
                  ? "Salvar 1 cadastro"
                  : `Salvar ${chosen.length} cadastros`}
            </button>
            <button type="button" className={btnSecondary} disabled={step === "saving"} onClick={search}>
              Buscar de novo
            </button>
          </>
        ) : (
          <button type="button" className={btnPrimary} disabled={step === "searching"} onClick={search}>
            <MagnifyingGlass size={15} aria-hidden="true" />
            {step === "searching" ? `Buscando ${found.length + 1} de ${clients.length}...` : "Buscar dados"}
          </button>
        )}
      </div>
    </Panel>
  );
}
