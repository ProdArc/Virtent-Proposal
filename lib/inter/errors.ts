export type InterErrorKind = "timeout" | "network" | "http" | "invalid_response";

export class InterError extends Error {
  constructor(
    readonly kind: InterErrorKind,
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = "InterError";
  }

  /** Falha passageira. Erro 4xx (fora o 429) não muda repetindo. */
  get transient(): boolean {
    if (this.kind === "timeout" || this.kind === "network") return true;
    return this.kind === "http" && (this.status === 429 || (this.status ?? 0) >= 500);
  }
}

/** Esconde CPF/CNPJ (com ou sem pontuação) em texto que pode acabar em log. */
export function maskDocuments(text: string): string {
  return text
    .replace(/(?<![A-Z0-9])[A-Z0-9]{2}\.?[A-Z0-9]{3}\.?[A-Z0-9]{3}\/?[A-Z0-9]{4}-?\d{2}(?![A-Z0-9])/gi, "[CNPJ]")
    .replace(/(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/g, "[CPF]");
}

interface Problem {
  title?: unknown;
  detail?: unknown;
  violacoes?: { razao?: unknown; propriedade?: unknown }[];
}

/**
 * Resume o corpo de erro do Inter. O campo `valor` de cada violação fica de
 * fora porque repete o dado enviado, que pode ser o CPF/CNPJ do cliente.
 */
export function describeProblem(body: string): string {
  let problem: Problem | null;
  try {
    problem = JSON.parse(body) as Problem | null;
  } catch {
    return "";
  }
  if (!problem || typeof problem !== "object") return "";
  const violations = Array.isArray(problem.violacoes)
    ? problem.violacoes.map((v) => [v?.propriedade, v?.razao].filter(Boolean).join(": "))
    : [];
  return maskDocuments([problem.title, problem.detail, ...violations].filter(Boolean).join(" | ")).slice(0, 500);
}
