/** CPF/CNPJ sem pontuação. Mantém letras: CNPJ novo pode ser alfanumérico desde julho de 2026. */
export function normalizeDocument(raw: string): string {
  return raw.replace(/[.\-/\s]/g, "").toUpperCase();
}

function checkDigit(chars: string, weights: number[]): number {
  // Código ASCII menos 48: vale o próprio número para dígitos e é a regra da Receita para letras.
  const sum = weights.reduce((total, weight, i) => total + (chars.charCodeAt(i) - 48) * weight, 0);
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

const CNPJ_WEIGHTS = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const CPF_WEIGHTS = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2];

/** Tipo do documento, ou null se for inválido (tamanho ou dígito verificador). */
export function documentKind(raw: string): "cpf" | "cnpj" | null {
  const doc = normalizeDocument(raw);
  const isCpf = /^\d{11}$/.test(doc);
  if (!isCpf && !/^[A-Z0-9]{12}\d{2}$/.test(doc)) return null;
  if (/^(.)\1+$/.test(doc)) return null;

  const weights = isCpf ? CPF_WEIGHTS : CNPJ_WEIGHTS;
  const base = doc.slice(0, -2);
  const first = checkDigit(base, weights.slice(1));
  const second = checkDigit(base + first, weights);
  return doc === `${base}${first}${second}` ? (isCpf ? "cpf" : "cnpj") : null;
}
