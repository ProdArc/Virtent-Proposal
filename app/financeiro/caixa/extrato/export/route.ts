import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { listMovements, KIND_LABEL } from "@/lib/cash";
import { localToday, stampLabel } from "@/lib/dates";
import { buildLedger, parseLedgerFilter } from "@/lib/ledger";

function csvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? "" : String(value);
  return `"${s.replace(/"/g, '""')}"`;
}

const brl = (n: number) => n.toFixed(2).replace(".", ",");

/** Extrato em CSV, com o mesmo recorte da tela e o saldo corrente em cada linha. */
export async function GET(request: NextRequest) {
  if (!(await getSessionUser())) {
    return new NextResponse("Não autorizado.", { status: 401 });
  }

  const filter = parseLedgerFilter(Object.fromEntries(request.nextUrl.searchParams));
  const rows = buildLedger(await listMovements(), filter);

  const header = [
    "Data",
    "Tipo",
    "Origem",
    "Descrição",
    "Contraparte",
    "Entrada",
    "Saída",
    "Saldo acumulado",
    "Estorno",
  ];

  const lines = [
    header.map(csvCell).join(";"),
    ...rows.map((m) =>
      [
        stampLabel(m.occurred_at),
        m.direction === "in" ? "Entrada" : "Saída",
        KIND_LABEL[m.kind],
        m.description,
        m.counterpart ?? "",
        m.direction === "in" ? brl(Number(m.amount)) : "",
        m.direction === "out" ? brl(Number(m.amount)) : "",
        brl(m.balance),
        m.isReversal ? "Sim" : "",
      ]
        .map(csvCell)
        .join(";")
    ),
  ];

  // ";" + BOM: o que o Excel pt-BR abre direto, sem assistente de importação.
  const csv = "﻿" + lines.join("\r\n");

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="extrato-caixa-${localToday()}.csv"`,
    },
  });
}
