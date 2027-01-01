import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { documentKind } from "../../lib/charges/document";
import { ChargeUncertainError, ChargeValidationError, DEFAULT_TERMS, type ChargeInput } from "../../lib/charges/types";
import { createInterCharges, decimalToCents } from "../../lib/inter/charges";
import { createInterClient } from "../../lib/inter/client";
import { maskDocuments } from "../../lib/inter/errors";
import { runChargeCheck } from "../../scripts/inter-charge-check";
import { startFakeInter } from "./fake-inter";

const TODAY = "2027-01-04";
const INPUT: ChargeInput = {
  reference: "C0001-202701",
  amountCents: 150_000,
  dueDate: "2027-01-14",
  payer: {
    name: "Empresa Fictícia Ltda",
    document: "11.222.333/0001-81",
    street: "Avenida Brasil",
    number: "1200",
    city: "Belo Horizonte",
    state: "mg",
    postalCode: "30110-000",
  },
  terms: DEFAULT_TERMS,
  message: ["Mensalidade de janeiro de 2027"],
};

let inter: Awaited<ReturnType<typeof startFakeInter>>;
before(async () => {
  inter = await startFakeInter();
});
beforeEach(() => inter.reset());
after(() => inter.close());

function setup() {
  const sleep = async () => {};
  const client = createInterClient(
    inter.config,
    { read: async () => null, write: async () => {} },
    { timeoutMs: 300, sleep }
  );
  return createInterCharges(client, { sleep, today: () => TODAY });
}

const emissions = () => inter.state.apiRequests.filter((r) => r.method === "POST" && r.path?.endsWith("/cobrancas"));
const onlyCharge = () => {
  assert.equal(inter.state.charges.size, 1);
  return [...inter.state.charges.values()][0];
};

test("emite com os campos da documentação", async () => {
  await setup().issue(INPUT);
  assert.deepEqual(onlyCharge().request, {
    seuNumero: "C0001-202701",
    valorNominal: 1500,
    dataVencimento: "2027-01-14",
    numDiasAgenda: 30,
    pagador: {
      cpfCnpj: "11222333000181",
      tipoPessoa: "JURIDICA",
      nome: "Empresa Fictícia Ltda",
      endereco: "Avenida Brasil",
      numero: "1200",
      cidade: "Belo Horizonte",
      uf: "MG",
      cep: "30110000",
    },
    multa: { codigo: "PERCENTUAL", taxa: 2 },
    mora: { codigo: "TAXAMENSAL", taxa: 1 },
    mensagem: { linha1: "Mensalidade de janeiro de 2027" },
    formasRecebimento: ["BOLETO", "PIX"],
  });
});

test("multa, juros, prazo e formas de recebimento são configuráveis", async () => {
  const terms = { finePercent: 0, monthlyInterestPercent: 0, daysToPayAfterDue: 5, methods: ["boleto" as const] };
  await setup().issue({ ...INPUT, terms });
  const { request } = onlyCharge();
  assert.equal(request.numDiasAgenda, 5);
  assert.deepEqual(request.formasRecebimento, ["BOLETO"]);
  assert.ok(!("multa" in request) && !("mora" in request));
});

test("centavos saem exatos", async () => {
  for (const cents of [250, 1999, 110_010, 123_456_789, 9_999_999_999]) {
    inter.state.charges.clear();
    await setup().issue({ ...INPUT, amountCents: cents });
    assert.equal(decimalToCents(onlyCharge().request.valorNominal), cents);
  }
});

test("lê valores em número ou texto sem erro de arredondamento", () => {
  assert.equal(decimalToCents("1234.56"), 123_456);
  assert.equal(decimalToCents(1234.5), 123_450);
  assert.equal(decimalToCents("0.07"), 7);
  assert.equal(decimalToCents(19.99), 1999);
  for (const bad of ["1.234,56", "", "-5.00", "1.999"]) assert.throws(() => decimalToCents(bad));
});

test("consulta: em processamento e depois com boleto e Pix", async () => {
  const provider = setup();
  const id = await provider.issue(INPUT);
  const first = await provider.get(id);
  assert.equal(first.status, "processing");
  assert.equal(first.boletoLine, null);
  const second = await provider.get(id);
  assert.equal(second.status, "open");
  assert.equal(second.amountCents, 150_000);
  assert.equal(second.boletoLine?.length, 47);
  assert.equal(second.pixCode, "pix-falso");
});

test("consulta de cobrança paga traz valor, data e forma", async () => {
  const provider = setup();
  const id = await provider.issue(INPUT);
  Object.assign(onlyCharge(), {
    situacao: "RECEBIDO",
    received: { valorTotalRecebido: "1530.50", origemRecebimento: "PIX", dataSituacao: "2027-01-20" },
  });
  const charge = await provider.get(id);
  assert.deepEqual(
    [charge.status, charge.receivedCents, charge.receivedVia, charge.statusDate],
    ["paid", 153_050, "pix", "2027-01-20"]
  );
});

test("situação desconhecida vira erro em vez de palpite", async () => {
  const provider = setup();
  const id = await provider.issue(INPUT);
  onlyCharge().situacao = "NOVIDADE";
  await assert.rejects(provider.get(id), { kind: "invalid_response" });
});

test("timeout depois de o banco criar: encontra pelo número e não duplica", async () => {
  inter.state.loseReplies = 1;
  const id = await setup().issue(INPUT);
  assert.ok(inter.state.charges.has(id));
  assert.equal(inter.state.charges.size, 1);
  assert.equal(emissions().length, 1);
});

test("timeout sem o banco criar: emite de novo uma vez só", async () => {
  inter.state.apiReplies.push("hang");
  await setup().issue(INPUT);
  assert.equal(inter.state.charges.size, 1);
  assert.equal(emissions().length, 2);
});

test("repetição barrada pela trava do Inter: acha a original", async () => {
  const provider = setup();
  // 1ª emissão se perde; a busca ainda não a vê; a repetição é recusada; a busca seguinte encontra.
  inter.state.apiReplies.push("hang", { status: 200, body: { cobrancas: [] } }, { status: 400, body: { title: "Duplicada" } });
  inter.state.charges.set("original", {
    request: { seuNumero: INPUT.reference, valorNominal: 1500, dataVencimento: INPUT.dueDate },
    situacao: "A_RECEBER",
  });
  assert.equal(await provider.issue(INPUT), "original");
  assert.equal(inter.state.charges.size, 1);
});

test("sem resposta nem na busca: avisa que é incerto e não emite outra", async () => {
  inter.state.apiReplies.push("hang", ...Array.from({ length: 4 }, () => ({ status: 503 })));
  await assert.rejects(setup().issue(INPUT), ChargeUncertainError);
  assert.equal(emissions().length, 1);
});

test("número já usado com outro valor não é aceito como se fosse a mesma", async () => {
  inter.state.charges.set("outra", {
    request: { seuNumero: INPUT.reference, valorNominal: 999, dataVencimento: INPUT.dueDate },
    situacao: "A_RECEBER",
  });
  inter.state.apiReplies.push("hang");
  await assert.rejects(setup().issue(INPUT), ChargeUncertainError);
  assert.equal(inter.state.charges.size, 1);
});

test("busca ignora número parecido e, na recuperação, cobrança cancelada", async () => {
  const provider = setup();
  const meta = { seuNumero: `${INPUT.reference}-M`, valorNominal: 1500, dataVencimento: INPUT.dueDate };
  inter.state.charges.set("meta", { request: meta, situacao: "A_RECEBER" });
  assert.deepEqual(await provider.findByReference(INPUT.reference, INPUT.dueDate), []);
  inter.state.charges.set("velha", { request: { ...meta, seuNumero: INPUT.reference }, situacao: "CANCELADO" });
  inter.state.apiReplies.push("hang");
  const id = await provider.issue(INPUT);
  assert.ok(id !== "velha" && id !== "meta");
});

test("dados recusados pelo Inter (4xx) não são repetidos nem procurados", async () => {
  inter.state.apiReplies.push({ status: 400, body: { title: "Dados inválidos." } });
  await assert.rejects(setup().issue(INPUT), { status: 400 });
  assert.equal(inter.state.apiRequests.length, 1);
});

test("cadastro incompleto lista todos os problemas e nem chama o banco", async () => {
  const payer = { name: "X", document: "11.222.333/0001-82", street: " ", city: "", state: "XX", postalCode: "123" };
  const error = await setup()
    .issue({ ...INPUT, payer })
    .then(() => assert.fail("deveria ter falhado"), (e: unknown) => e);
  assert.ok(error instanceof ChargeValidationError);
  assert.deepEqual(error.problems, ["CPF/CNPJ inválido", "falta o endereço", "falta a cidade", "UF inválida", "CEP inválido"]);
  assert.equal(inter.state.tokenRequests.length + inter.state.apiRequests.length, 0);
});

test("valor, vencimento e condições inválidos são barrados", async () => {
  const bad: Partial<ChargeInput>[] = [
    { amountCents: 249 },
    { amountCents: 1000.5 },
    { amountCents: Number.NaN },
    { dueDate: "2027-01-03" },
    { dueDate: "2027-02-30" },
    { dueDate: "14/01/2027" },
    { reference: "C0001-202701-MUITO" },
    { terms: { ...DEFAULT_TERMS, daysToPayAfterDue: 61 } },
    { terms: { ...DEFAULT_TERMS, methods: ["pix"] } },
  ];
  for (const change of bad) {
    await assert.rejects(setup().issue({ ...INPUT, ...change }), ChargeValidationError, JSON.stringify(change));
  }
});

test("CPF e CNPJ: dígito verificador, inclusive o CNPJ novo com letras", () => {
  assert.equal(documentKind("529.982.247-25"), "cpf");
  assert.equal(documentKind("11.222.333/0001-81"), "cnpj");
  assert.equal(documentKind("12.ABC.345/01DE-35"), "cnpj");
  for (const bad of ["", "11111111111", "52998224724", "11222333000180", "12ABC34501DE36"]) assert.equal(documentKind(bad), null);
  assert.equal(maskDocuments("doc 12.ABC.345/01DE-35"), "doc [CNPJ]");
});

test("PDF válido é devolvido; resposta estranha vira erro", async () => {
  const provider = setup();
  const id = await provider.issue(INPUT);
  assert.match((await provider.getPdf(id)).toString(), /^%PDF-/);
  inter.state.apiReplies.push({ status: 200, body: { pdf: "bm90LWEtcGRm" } });
  await assert.rejects(provider.getPdf(id), { kind: "invalid_response" });
});

test("cancela, e cancelar de novo ou com resposta perdida não dá erro", async () => {
  const provider = setup();
  const id = await provider.issue(INPUT);
  inter.state.loseReplies = 1;
  await provider.cancel(id, "Cliente saiu");
  assert.equal(onlyCharge().situacao, "CANCELADO");
  await provider.cancel(id, "Cliente saiu");
});

test("cancelamento recusado de verdade aparece como erro", async () => {
  const provider = setup();
  const id = await provider.issue(INPUT);
  inter.state.apiReplies.push({ status: 403 });
  await assert.rejects(provider.cancel(id, "x"), { status: 403 });
});

test("o roteiro de teste do sandbox funciona do começo ao fim", async () => {
  const dir = await mkdtemp(join(tmpdir(), "inter-pdf-"));
  try {
    const sleep = async () => {};
    const client = createInterClient(inter.config, { read: async () => null, write: async () => {} }, { sleep });
    const pdf = join(dir, "boleto.pdf");
    const result = await runChargeCheck(createInterCharges(client, { sleep }), pdf, () => {}, sleep);
    assert.deepEqual([result.issued.status, result.found.length, result.canceled.status], ["open", 1, "canceled"]);
    assert.match(await readFile(pdf, "utf8"), /^%PDF-/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
