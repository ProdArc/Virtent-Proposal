import "server-only";
import type { Address } from "./address";
import { documentKind, normalizeDocument } from "./charges/document";

// Serviço público com os dados da Receita. Só o CNPJ sai daqui.
const BASE_URL = "https://brasilapi.com.br/api/cnpj/v1";
// Sem se identificar, a BrasilAPI recusa com 403 o nome padrão do Node.
const USER_AGENT = "consulta-cnpj/1.0";

interface BrasilApiCnpj {
  razao_social?: string | null;
  descricao_tipo_de_logradouro?: string | null;
  logradouro?: string | null;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  municipio?: string | null;
  uf?: string | null;
  cep?: string | number | null;
  descricao_situacao_cadastral?: string | null;
}

const LOWER = new Set(["da", "das", "de", "do", "dos", "e"]);

/** "AVENIDA  DAS ROSAS" -> "Avenida das Rosas" */
function tidy(raw: string | null | undefined): string {
  return (raw ?? "")
    .trim()
    .toLocaleLowerCase("pt-BR")
    .split(/\s+/)
    .map((word, i) => (i > 0 && LOWER.has(word) ? word : word.charAt(0).toLocaleUpperCase("pt-BR") + word.slice(1)))
    .join(" ");
}

export type CompanyLookup = { address: Address; legalName: string; warning?: string } | { error: string };

export async function lookupCompany(cnpj: string, request: typeof fetch = fetch): Promise<CompanyLookup> {
  if (documentKind(cnpj) !== "cnpj") return { error: "CNPJ inválido. Confira os números." };

  let response: Response;
  let data: BrasilApiCnpj;
  try {
    response = await request(`${BASE_URL}/${normalizeDocument(cnpj)}`, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (response.status === 404) return { error: "CNPJ não encontrado na Receita." };
    if (!response.ok) throw new Error(String(response.status));
    data = (await response.json()) as BrasilApiCnpj;
  } catch (error) {
    console.error("[cnpj] a consulta falhou:", error instanceof Error ? error.message : "erro desconhecido");
    return { error: "A consulta de CNPJ não respondeu. Tente de novo ou preencha à mão." };
  }

  const state = (data.uf ?? "").trim().toUpperCase();
  const postalCode = String(data.cep ?? "").replace(/\D/g, "");
  if (!data.logradouro || !data.municipio || !state || state === "EX" || !postalCode) {
    return { error: "A Receita não tem o endereço completo. Preencha à mão." };
  }
  const situation = data.descricao_situacao_cadastral?.trim().toUpperCase();
  return {
    // Como está na Receita: é assim que a nota fiscal espera.
    legalName: (data.razao_social ?? "").trim().replace(/\s+/g, " "),
    address: {
      street: tidy(`${data.descricao_tipo_de_logradouro ?? ""} ${data.logradouro}`),
      number: (data.numero ?? "").trim(),
      complement: tidy(data.complemento),
      district: tidy(data.bairro),
      city: tidy(data.municipio),
      state,
      postalCode: postalCode.padStart(8, "0"),
    },
    ...(situation && situation !== "ATIVA" ? { warning: `Situação na Receita: ${situation.toLowerCase()}.` } : {}),
  };
}
