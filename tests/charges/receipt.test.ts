import assert from "node:assert/strict";
import { test } from "node:test";
import { hasReceipt, receiptRows, renderReceipt } from "../../lib/charges/receipt";
import type { BankChargeRow } from "../../lib/charges/store";
import { renderChargeEmail } from "../../lib/email";
import type { FinancialBillingRow, FinancialClientRow } from "../../lib/financial";

const charge = (extra = {}) =>
  ({
    reference: "C0001-202701", amount_cents: 150000, due_date: "2027-01-10", received_cents: 150000, received_via: "pix", received_on: "2027-01-05",
    settled_at: "2027-01-05T15:00:00Z", boleto_line: "1".repeat(47), provider_id: "00000000-0000-4000-8000-000000000001", pix_code: null, ...extra,
  }) as unknown as BankChargeRow;
const client = (extra = {}) => ({ name: "Empresa Fictícia (Matriz) — São José", cnpj: "11.222.333/0001-81", ...extra }) as unknown as FinancialClientRow;
const billing = { id: "b", due_date: "2027-01-10", kind: "monthly", monthly_value: 1500, commission_pct: 0, revenue_amount: 0 } as unknown as FinancialBillingRow;
const row = (label: string, ...args: Parameters<typeof receiptRows>) => receiptRows(...args).find(([l]) => l === label)?.[1];

test("só existe comprovante depois da baixa", () => {
  assert.equal(hasReceipt(charge()), true);
  for (const missing of ["settled_at", "received_cents", "received_on"]) assert.equal(hasReceipt(charge({ [missing]: null })), false);
});

test("o PDF é íntegro: cada posição da tabela aponta para o seu objeto", () => {
  const pdf = renderReceipt(charge(), client({ name: "Nome Longo ".repeat(12) + "漢" }), billing).toString("latin1");
  assert.ok(pdf.startsWith("%PDF-1.4") && pdf.endsWith("%%EOF\n"));
  const start = Number(pdf.match(/startxref\n(\d+)/)![1]);
  assert.ok(pdf.slice(start).startsWith("xref"));
  const offsets = [...pdf.slice(start).matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]));
  assert.equal(offsets.length, 7);
  offsets.forEach((at, i) => assert.ok(pdf.slice(at).startsWith(`${i + 1} 0 obj`)));
  const [, length, content] = pdf.match(/\/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/)!;
  assert.equal(content.length, Number(length));
});

test("parênteses e acentos do nome não quebram o texto", () => {
  const pdf = renderReceipt(charge(), client(), billing).toString("latin1");
  assert.ok(pdf.includes("(Empresa Fictícia \\(Matriz\\) - São José)"));
});

test("mostra a diferença só quando existe, com o nome certo", () => {
  assert.equal(receiptRows(charge(), client(), billing).some(([l]) => /Multa|mais|menos/.test(l)), false);
  assert.match(row("Multa e juros", charge({ received_cents: 153000, received_on: "2027-01-12" }), client(), billing)!, /30,00/);
  assert.match(row("Valor a mais", charge({ received_cents: 151000 }), client(), billing)!, /10,00/);
  assert.match(row("Valor a menos", charge({ received_cents: 149000 }), client(), billing)!, /10,00/);
});

test("CPF sai parcialmente oculto; CNPJ sai inteiro", () => {
  assert.equal(row("CPF/CNPJ", charge(), client({ cnpj: "12.345.678/909" }), billing), "***.456.789-**");
  assert.equal(row("CPF/CNPJ", charge(), client(), billing), "11.222.333/0001-81");
});

test("no e-mail, o código Pix não tem endereço que vire link e é copiado igual", () => {
  const code = "000201BR.GOV.BCB.PIX2576spi-qrcode.bancointer.com.br/spi/pj/v2/cobv/abc5204";
  const { html } = renderChargeEmail("boleto", client({ email: "x@exemplo.com" }), billing, charge({ pix_code: code }), false);
  assert.ok(!html.includes("bancointer.com"));
  assert.ok(html.replace(/<\/?span>/g, "").includes(code));
});
