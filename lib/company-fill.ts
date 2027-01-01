import "server-only";
import { parseAddress } from "./address";
import { documentKind } from "./charges/document";
import { lookupCompany } from "./cnpj-lookup";
import { fillClientCompany, type FinancialClientRow } from "./financial";

/** Falta algo que a Receita tem: endereço ou razão social. */
export const lacksCompanyData = (client: FinancialClientRow) =>
  !client.canceled_at && documentKind(client.cnpj ?? "") === "cnpj" && (!client.address_street || !client.legal_name);

/**
 * Completa o cadastro com os dados da Receita, sem trocar o que já está lá.
 * Devolve o motivo quando precisa de uma pessoa, ou null quando gravou. Empresa
 * que não está ativa não é gravada sozinha: o CNPJ pode ser de outra.
 */
export async function completeClient(client: FinancialClientRow, request?: typeof fetch): Promise<string | null> {
  const found = await lookupCompany(client.cnpj ?? "", request);
  if ("error" in found) return found.error;
  if (found.warning) return `${found.warning} Confira o CNPJ e preencha pela ficha do cliente.`;
  if (!found.legalName) return "A Receita não informou a razão social.";
  const address = parseAddress((field) => found.address[field]);
  if ("error" in address) return address.error;
  await fillClientCompany(client.id, address.data, found.legalName);
  return null;
}

/** Para depois de salvar um cliente: a falta dos dados não pode atrapalhar o cadastro. */
export async function tryCompleteClient(client: FinancialClientRow | null): Promise<void> {
  if (!client || !lacksCompanyData(client)) return;
  try {
    await completeClient(client);
  } catch (error) {
    console.error("[cnpj] não completou o cadastro:", error instanceof Error ? error.message : "erro desconhecido");
  }
}
