import "server-only";
import { shiftDay } from "../dates";
import { decimalToCents } from "./charges";
import type { InterClient } from "./client";
import { InterError, maskDocuments } from "./errors";

export interface InvestmentMove {
  day: string;
  /** Positivo: aplicou. Negativo: resgatou. */
  cents: number;
  title: string;
}

export interface InvestmentMoves {
  /** Primeiro dia que o banco respondeu. */
  since: string;
  /** Do mais novo para o mais antigo. */
  moves: InvestmentMove[];
  /** Parecem investimento pelo nome, mas o Inter marcou com outro tipo: ficam fora da soma, para uma pessoa conferir. */
  unsure: InvestmentMove[];
}

interface Entry {
  dataEntrada?: string;
  tipoTransacao?: string;
  tipoOperacao?: string;
  valor?: string | number;
  titulo?: string;
  descricao?: string;
}

// O Inter aceita no máximo 90 dias por consulta, contando o primeiro e o último.
const WINDOW_DAYS = 89;
const LOOKS_LIKE = /aplica[cç]|resgat|invest|\bcdb\b|\blc[ia]\b|\bfundo/i;

function toMove(entry: Entry): InvestmentMove {
  const cents = decimalToCents(String(entry.valor ?? "").replace(/^-/, ""));
  if (entry.tipoOperacao !== "D" && entry.tipoOperacao !== "C") {
    throw new InterError("invalid_response", "Inter devolveu uma movimentação sem dizer se é entrada ou saída.");
  }
  return {
    day: entry.dataEntrada ?? "",
    cents: entry.tipoOperacao === "D" ? cents : -cents,
    title: maskDocuments([entry.titulo, entry.descricao].filter(Boolean).join(" · ")).slice(0, 80) || "Sem descrição",
  };
}

/** Aplicações e resgates do extrato entre dois dias. Só leitura. */
export async function fetchInvestmentMoves(client: InterClient, from: string, to: string): Promise<InvestmentMoves> {
  const result: InvestmentMoves = { since: to, moves: [], unsure: [] };
  for (let end = to; end >= from; ) {
    const earliest = shiftDay(end, -WINDOW_DAYS);
    const start = earliest > from ? earliest : from;
    let entries: Entry[];
    try {
      const data = await client.call<{ transacoes?: Entry[] } | undefined>(
        { method: "GET", path: `/banking/v2/extrato?dataInicio=${start}&dataFim=${end}` },
        { attempts: 2 }
      );
      if (!Array.isArray(data?.transacoes)) {
        throw new InterError("invalid_response", "Inter devolveu o extrato em formato inesperado.");
      }
      entries = data.transacoes;
    } catch (error) {
      // Período antigo recusado: provavelmente a conta ainda não existia.
      const refused = error instanceof InterError && (error.status === 400 || error.status === 404);
      if (refused && end !== to) break;
      throw error;
    }
    for (const entry of entries) {
      if (entry.tipoTransacao === "INVESTIMENTO") result.moves.push(toMove(entry));
      else if (LOOKS_LIKE.test(`${entry.titulo ?? ""} ${entry.descricao ?? ""}`)) result.unsure.push(toMove(entry));
    }
    result.since = start;
    end = shiftDay(start, -1);
  }
  const newest = (a: InvestmentMove, b: InvestmentMove) => b.day.localeCompare(a.day);
  result.moves.sort(newest);
  result.unsure.sort(newest);
  return result;
}
