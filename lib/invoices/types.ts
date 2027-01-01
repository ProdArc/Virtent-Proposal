import type { Payer } from "../charges/types";

export type InvoiceStatus = "processing" | "authorized" | "rejected" | "canceled";

export interface InvoiceInput {
  reference: string;
  amountCents: number;
  /** `name` aqui é a razão social. */
  customer: Payer;
  /** Código do município no IBGE. */
  cityCode: string;
}

/** Como a nota está no emissor. */
export interface InvoiceState {
  status: InvoiceStatus;
  number: string | null;
  accessKey: string | null;
  /** Consulta pública no portal do governo. */
  publicUrl: string | null;
  pdfUrl: string | null;
  /** Motivo da recusa. */
  problem: string | null;
}

export interface InvoiceProvider {
  /** false no ambiente de testes: a nota não tem valor fiscal e nunca vai para o cliente. */
  live: boolean;
  /** Só confirma o recebimento: a autorização vem depois, por `get`. */
  issue(input: InvoiceInput): Promise<void>;
  /** null: o emissor não conhece esta referência. */
  get(reference: string): Promise<InvoiceState | null>;
  getPdf(url: string): Promise<Buffer>;
  cancel(reference: string, reason: string): Promise<void>;
}

/** Com certeza não virou nota: dá para corrigir e enviar de novo. */
export class InvoiceRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvoiceRejectedError";
  }
}
