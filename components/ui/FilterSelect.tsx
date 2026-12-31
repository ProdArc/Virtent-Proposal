"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { filterFieldClass } from "@/components/financeiro/ui";

/**
 * Select que navega sozinho ao trocar de valor — filtro server-side via query
 * string, sem estado no client. Preserva os outros filtros já ativos na URL,
 * pra combinar vários (ex: período + cliente) sem um zerar o outro.
 */
export function FilterSelect({
  name,
  label,
  defaultValue,
  options,
  basePath,
}: {
  name: string;
  /** Nome do filtro para leitor de tela. */
  label: string;
  defaultValue: string;
  options: { value: string; label: string }[];
  basePath: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  return (
    <select
      // "Limpar filtros" muda a URL por fora: a chave refaz o campo com o valor novo.
      key={defaultValue}
      name={name}
      aria-label={label}
      defaultValue={defaultValue}
      onChange={(e) => {
        const params = new URLSearchParams(searchParams.toString());
        if (e.target.value) {
          params.set(name, e.target.value);
        } else {
          params.delete(name);
        }
        const query = params.toString();
        router.push(query ? `${basePath}?${query}` : basePath, { scroll: false });
      }}
      className={filterFieldClass}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}
