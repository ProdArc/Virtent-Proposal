/**
 * Contrato de cobrança bancária, sem nada específico de banco: o resto do
 * sistema fala só com esta interface, e trocar de banco é escrever outra
 * implementação (a do Inter está em lib/inter/charges.ts).
 *
 * Dinheiro sempre em centavos inteiros. Datas sempre "AAAA-MM-DD".
 */
export type PaymentMethod = "boleto" | "pix";

export type ChargeStatus =
  | "processing"
  | "open"
  | "overdue"
  | "paid"
  /** Marcada como recebida à mão no banco: o dinheiro não passou por esta cobrança. */
  | "marked_paid"
  | "canceled"
  | "expired"
  | "failed";

/** Ainda pode ser pago (ou está para poder). */
export const LIVE_STATUSES: ReadonlySet<ChargeStatus> = new Set(["processing", "open", "overdue"]);

/** Situações em que o boleto não vale mais: o número pode voltar a ser usado. */
export const DEAD_STATUSES: ReadonlySet<ChargeStatus> = new Set(["canceled", "expired", "failed"]);

export interface Payer {
  name: string;
  /** CPF ou CNPJ, com ou sem pontuação. */
  document: string;
  street: string;
  number?: string;
  complement?: string;
  district?: string;
  city: string;
  state: string;
  postalCode: string;
}

export interface ChargeTerms {
  finePercent: number;
  monthlyInterestPercent: number;
  /** Dias corridos depois do vencimento; passado o prazo, o banco cancela sozinho. */
  daysToPayAfterDue: number;
  methods: PaymentMethod[];
}

// Provisório até a Virtent confirmar o que está no contrato.
export const DEFAULT_TERMS: ChargeTerms = {
  finePercent: 2,
  monthlyInterestPercent: 1,
  daysToPayAfterDue: 30,
  methods: ["boleto", "pix"],
};

export interface ChargeInput {
  /** Nosso número, único por cobrança (ex.: C0001-202701). */
  reference: string;
  amountCents: number;
  dueDate: string;
  payer: Payer;
  terms: ChargeTerms;
  /** Até 5 linhas impressas no boleto. */
  message?: string[];
}

export interface Charge {
  /** Identificador da cobrança no banco. */
  id: string;
  reference: string;
  status: ChargeStatus;
  amountCents: number;
  dueDate: string;
  /** Data da última mudança de situação: numa cobrança paga, o dia do pagamento. */
  statusDate: string | null;
  receivedCents: number | null;
  receivedVia: PaymentMethod | null;
  /** Linha digitável. Vazia enquanto o banco processa a emissão. */
  boletoLine: string | null;
  /** Pix copia e cola. Vazio também se a conta não tiver chave Pix. */
  pixCode: string | null;
}

/** Aviso (webhook) do banco. Não prova nada: serve só para saber qual cobrança consultar. */
export interface ChargeNotice {
  chargeId: string;
  /** Igual em todos os reenvios do mesmo aviso. */
  key: string;
  status: ChargeStatus | null;
  /** O que vale guardar para conferência, sem dados pessoais. */
  details: Record<string, string>;
}

export interface ChargeProvider {
  /** false no ambiente de testes do banco: nada do que ele emite pode chegar a um cliente. */
  readonly live: boolean;
  /** Dia em que o acesso ao banco vence (certificado), se der para saber. */
  readonly credentialsExpireOn: string | null;
  /**
   * Emite e devolve o identificador no banco. A emissão é assíncrona: boleto e
   * Pix aparecem depois, em `get`. Lança ChargeValidationError se os dados
   * estiverem errados e ChargeUncertainError se não der para saber se foi criada.
   * Qualquer outro erro significa que a cobrança NÃO foi criada.
   */
  issue(input: ChargeInput): Promise<string>;
  get(id: string): Promise<Charge>;
  findByReference(reference: string, dueDate: string): Promise<Charge[]>;
  getPdf(id: string): Promise<Buffer>;
  cancel(id: string, reason: string): Promise<void>;
  /** Endereço que o banco chama quando uma cobrança muda. */
  setNoticeUrl(url: string): Promise<void>;
  /** Lê o corpo de um webhook. Devolve null se não tiver o formato do banco. */
  readNotices(body: string): ChargeNotice[] | null;
}

/** Cadastro ou valor inválido. Repetir não adianta: alguém precisa corrigir. */
export class ChargeValidationError extends Error {
  constructor(readonly problems: string[]) {
    super(`Cobrança não emitida: ${problems.join("; ")}.`);
    this.name = "ChargeValidationError";
  }
}

/**
 * O banco não confirmou se criou a cobrança. Nunca emitir de novo sem antes
 * procurar com `findByReference`.
 */
export class ChargeUncertainError extends Error {
  constructor(reference: string, detail: string) {
    super(`Não foi possível confirmar a cobrança ${reference}: ${detail}`);
    this.name = "ChargeUncertainError";
  }
}
