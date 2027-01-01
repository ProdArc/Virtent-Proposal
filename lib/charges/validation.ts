import { STATES } from "../address";
import { shiftDay } from "../dates";
import { documentKind } from "./document";
import type { ChargeInput, Payer } from "./types";

/** O que falta no cadastro do cliente para o banco aceitar um boleto. */
export function findPayerProblems(payer: Payer): string[] {
  const problems: string[] = [];
  const check = (ok: boolean, problem: string) => {
    if (!ok) problems.push(problem);
  };
  check(payer.name.trim() !== "", "falta o nome do cliente");
  check(documentKind(payer.document) !== null, payer.document.trim() ? "CPF/CNPJ inválido" : "falta o CPF/CNPJ");
  check(payer.street.trim() !== "", "falta o endereço");
  check(payer.city.trim() !== "", "falta a cidade");
  check(STATES.includes(payer.state.trim().toUpperCase()), payer.state.trim() ? "UF inválida" : "falta a UF");
  check(
    /^\d{8}$/.test(payer.postalCode.replace(/[.\-\s]/g, "")),
    payer.postalCode.trim() ? "CEP inválido" : "falta o CEP"
  );
  return problems;
}

/** "falta o endereço, a cidade e o CEP" em vez de repetir "falta" a cada item. */
export function joinProblems(problems: string[]): string {
  const missing = problems.filter((p) => p.startsWith("falta ")).map((p) => p.slice(6));
  const wrong = problems.filter((p) => !p.startsWith("falta "));
  const list = new Intl.ListFormat("pt-BR").format(missing);
  return [missing.length ? `falta ${list}` : "", ...wrong].filter(Boolean).join("; ");
}

/** Lista tudo que falta ou está errado, para a pessoa corrigir o cadastro de uma vez. */
export function findChargeProblems(input: ChargeInput, today: string): string[] {
  const { payer, terms } = input;
  const problems: string[] = [];
  const check = (ok: boolean, problem: string) => {
    if (!ok) problems.push(problem);
  };

  check(/^[A-Za-z0-9-]{1,15}$/.test(input.reference), "número da cobrança inválido");
  check(Number.isSafeInteger(input.amountCents), "valor precisa estar em centavos inteiros");
  check(input.amountCents >= 250, "valor abaixo do mínimo de R$ 2,50");
  check(input.amountCents <= 9_999_999_999, "valor acima do máximo aceito");

  if (!isRealDay(input.dueDate)) problems.push("data de vencimento inválida");
  else check(input.dueDate >= today, "vencimento já passou");

  problems.push(...findPayerProblems(payer));

  check(isPercent(terms.finePercent), "multa inválida");
  check(isPercent(terms.monthlyInterestPercent), "juros inválidos");
  check(
    Number.isInteger(terms.daysToPayAfterDue) && terms.daysToPayAfterDue >= 0 && terms.daysToPayAfterDue <= 60,
    "prazo depois do vencimento precisa ser de 0 a 60 dias"
  );
  check(terms.methods.includes("boleto"), "boleto é obrigatório entre as formas de recebimento");
  return problems;
}

const isPercent = (value: number) => Number.isFinite(value) && value >= 0 && value <= 100;

function isRealDay(day: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T12:00:00Z`)) && shiftDay(day, 0) === day;
}
