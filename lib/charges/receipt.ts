import { stampLabel } from "../dates";
import { displayDocument, formatBoletoLine } from "../format";
import { paymentLabel } from "../financeiro-status";
import type { FinancialBillingRow, FinancialClientRow } from "../financial";
import type { BankChargeRow } from "./store";

/**
 * Comprovante em PDF do que o banco confirmou. A API do Inter não fornece um,
 * e estes dados já estão guardados: ele é montado a cada abertura, sem arquivo
 * para gravar, perder ou ficar desatualizado.
 */

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const money = (cents: number) => currency.format(cents / 100);
const day = (iso: string) => iso.split("-").reverse().join("/");

export const hasReceipt = (charge: BankChargeRow) =>
  Boolean(charge.settled_at && charge.received_on && charge.received_cents !== null);

/** CPF é dado pessoal: no papel que circula, só o meio aparece. */
function payerDocument(raw: string | null): string {
  const text = displayDocument(raw);
  return text.length === 14 ? `***${text.slice(3, 11)}-**` : text;
}

export function receiptRows(charge: BankChargeRow, client: FinancialClientRow, billing: FinancialBillingRow): [string, string][] {
  const extra = charge.received_cents! - charge.amount_cents;
  const late = charge.received_on! > charge.due_date;
  const rows: [string, string][] = [
    ["Pagador", client.name],
    ["CPF/CNPJ", payerDocument(client.cnpj)],
    ["Referente a", paymentLabel(billing)],
    ["Pago em", day(charge.received_on!)],
    ["Forma de pagamento", charge.received_via === "pix" ? "Pix" : "Boleto"],
    ["Vencimento", day(charge.due_date)],
    ["Valor do boleto", money(charge.amount_cents)],
    [extra > 0 ? (late ? "Multa e juros" : "Valor a mais") : "Valor a menos", extra ? money(Math.abs(extra)) : ""],
    ["Número da cobrança", charge.reference],
    ["Linha digitável", formatBoletoLine(charge.boleto_line ?? "")],
    ["Código no Banco Inter", charge.provider_id ?? ""],
  ];
  return rows.filter(([, value]) => value);
}

const PAGE = { width: 595, height: 842, margin: 56 };
const VALUE_X = 210;
// Cabe na largura mesmo com um nome todo em maiúsculas.
const VALUE_CHARS = 42;

function wrap(text: string, size: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(" ").flatMap((w) => w.match(new RegExp(`.{1,${size}}`, "g")) ?? [])) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + word.length < size) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/** As fontes padrão do PDF só têm o alfabeto latino: o que não existir nelas vira "?". */
const pdfText = (text: string) =>
  text
    .normalize("NFC")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s/g, " ")
    .replace(/[^\x20-\xff]/g, "?")
    .replace(/[\\()]/g, "\\$&");

export function renderReceipt(charge: BankChargeRow, client: FinancialClientRow, billing: FinancialBillingRow): Buffer {
  const draw: string[] = [];
  const text = (value: string, x: number, y: number, size: number, { bold = false, gray = 0.1 } = {}) =>
    draw.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${gray} g ${x} ${y} Td (${pdfText(value)}) Tj ET`);
  const line = (y: number) => draw.push(`0.85 G 0.7 w ${PAGE.margin} ${y} m ${PAGE.width - PAGE.margin} ${y} l S`);

  let y = PAGE.height - 80;
  text("Virtent", PAGE.margin, y, 12, { bold: true });
  text("Comprovante de recebimento", PAGE.margin, (y -= 34), 20, { bold: true });
  text("Valor recebido", PAGE.margin, (y -= 42), 10, { gray: 0.4 });
  text(money(charge.received_cents!), PAGE.margin, (y -= 28), 26, { bold: true });
  line((y -= 24));

  for (const [label, value] of receiptRows(charge, client, billing)) {
    y -= 22;
    text(label, PAGE.margin, y, 10.5, { gray: 0.4 });
    wrap(value, VALUE_CHARS).forEach((part, i) => text(part, VALUE_X, i ? (y -= 14) : y, 10.5));
  }

  line((y -= 20));
  text(`Pagamento confirmado pelo Banco Inter e registrado em ${stampLabel(charge.settled_at!)}.`, PAGE.margin, (y -= 20), 9, { gray: 0.4 });
  text("Documento emitido pela Virtent. Não substitui o comprovante do banco de quem pagou.", PAGE.margin, y - 13, 9, { gray: 0.4 });

  const content = draw.join("\n");
  const font = (name: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    font("Helvetica"),
    font("Helvetica-Bold"),
    `<< /Title (${pdfText(`Comprovante ${charge.reference}`)}) >>`,
  ];
  let file = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = file.length;
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  file += offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("");
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  // Em latin1 cada caractere é um byte, então as posições acima valem para o arquivo.
  return Buffer.from(file, "latin1");
}
