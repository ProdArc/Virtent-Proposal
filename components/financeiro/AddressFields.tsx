"use client";

import { MagnifyingGlass } from "@phosphor-icons/react";
import { useId, useRef, useState, useTransition } from "react";
import { lookupCompanyAction } from "@/app/financeiro/actions";
import { formatPostalCode, STATES, type Address } from "@/lib/address";
import type { FinancialClientRow } from "@/lib/financial";
import { btnSecondary, inputClass, labelClass } from "./ui";

const fromClient = (client?: FinancialClientRow): Address => ({
  street: client?.address_street ?? "",
  number: client?.address_number ?? "",
  complement: client?.address_complement ?? "",
  district: client?.address_district ?? "",
  city: client?.address_city ?? "",
  state: client?.address_state ?? "",
  postalCode: formatPostalCode(client?.address_postal_code ?? ""),
});

const FIELDS: { key: Exclude<keyof Address, "state">; label: string; span: string; maxLength: number }[] = [
  { key: "postalCode", label: "CEP", span: "sm:col-span-2", maxLength: 9 },
  { key: "street", label: "Rua ou avenida", span: "sm:col-span-4", maxLength: 100 },
  { key: "number", label: "Número", span: "sm:col-span-2", maxLength: 10 },
  { key: "complement", label: "Complemento", span: "sm:col-span-4", maxLength: 30 },
  { key: "district", label: "Bairro", span: "sm:col-span-2", maxLength: 60 },
  { key: "city", label: "Cidade", span: "sm:col-span-3", maxLength: 60 },
];

/** Razão social e endereço do cliente, com busca pelo CNPJ que está no mesmo formulário. */
export function AddressFields({ client }: { client?: FinancialClientRow }) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const [legalName, setLegalName] = useState(client?.legal_name ?? "");
  const [address, setAddress] = useState(() => fromClient(client));
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  function search() {
    const form = root.current?.closest("form");
    const cnpj = form ? String(new FormData(form).get("cnpj") ?? "") : "";
    if (!cnpj) {
      setNotice({ text: "Preencha o CNPJ primeiro.", error: true });
      return;
    }
    setNotice(null);
    startTransition(async () => {
      const result = await lookupCompanyAction(cnpj).catch(() => ({ error: "A consulta falhou. Tente de novo." }));
      if ("error" in result) {
        setNotice({ text: result.error, error: true });
        return;
      }
      if (result.legalName) setLegalName(result.legalName);
      setAddress({ ...result.address, postalCode: formatPostalCode(result.address.postalCode) });
      setNotice({ text: `${result.warning ? `${result.warning} ` : ""}Confira antes de salvar.`, error: Boolean(result.warning) });
    });
  }

  const change = (key: keyof Address, value: string) => setAddress((current) => ({ ...current, [key]: value }));

  return (
    <div ref={root}>
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" className={btnSecondary} disabled={pending} onClick={search}>
          <MagnifyingGlass size={15} aria-hidden="true" />
          {pending ? "Buscando..." : "Buscar pelo CNPJ"}
        </button>
        <p
          role="status"
          className={`min-w-0 flex-1 text-xs ${notice?.error ? "font-medium text-overdue-ink" : "text-secondary-ink"}`}
        >
          {notice?.text ?? "Consulta os dados da Receita na BrasilAPI. Só o CNPJ é enviado."}
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-6">
        <div className="sm:col-span-6">
          <label htmlFor={`${id}-legalName`} className={labelClass}>
            Razão social
          </label>
          <input
            id={`${id}-legalName`}
            name="legalName"
            type="text"
            autoComplete="off"
            maxLength={150}
            value={legalName}
            onChange={(e) => setLegalName(e.target.value)}
            aria-describedby={`${id}-legalName-dica`}
            className={inputClass}
          />
          <p id={`${id}-legalName-dica`} className="mt-1 text-xs text-secondary-ink">
            O nome da empresa na Receita. Vai na nota fiscal; em pessoa física, pode ficar vazio.
          </p>
        </div>
        {FIELDS.map(({ key, label, span, maxLength }) => (
          <div key={key} className={span}>
            <label htmlFor={`${id}-${key}`} className={labelClass}>
              {label}
            </label>
            <input
              id={`${id}-${key}`}
              name={`address.${key}`}
              type="text"
              inputMode={key === "postalCode" ? "numeric" : undefined}
              autoComplete="off"
              maxLength={maxLength}
              value={address[key]}
              onChange={(e) => change(key, key === "postalCode" ? formatPostalCode(e.target.value) : e.target.value)}
              className={inputClass}
            />
          </div>
        ))}
        <div className="sm:col-span-1">
          <label htmlFor={`${id}-state`} className={labelClass}>
            UF
          </label>
          <select
            id={`${id}-state`}
            name="address.state"
            value={address.state}
            onChange={(e) => change("state", e.target.value)}
            className={inputClass}
          >
            <option value="">-</option>
            {STATES.map((uf) => (
              <option key={uf}>{uf}</option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
