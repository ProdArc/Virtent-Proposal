import Link from "next/link";
import { Megaphone, Plus, ProhibitInset, Rows, SquaresFour } from "@phosphor-icons/react/dist/ssr";
import {
  distinctSegments,
  listAllBillings,
  listFinancialClients,
  type FinancialBillingRow,
  type FinancialClientRow,
} from "@/lib/financial";
import { cnpjDigits } from "@/lib/cnpj";
import {
  billingState,
  bucketOf,
  BUCKETS,
  clientStatus,
  dueText,
  matchesFilter,
  missingToSend,
  STATE_LABEL,
  sumItems,
  todayIso,
  worstState,
  type Bucket,
  type ClientStatus,
  type StatusFilter,
} from "@/lib/financeiro-status";
import { dayOf, shiftMonth } from "@/lib/dates";
import { splitClientName } from "@/lib/format";
import { FilterSelect } from "@/components/ui/FilterSelect";
import { ClientBoard, type BoardGroup, type BoardRow } from "@/components/financeiro/ClientBoard";
import { ClientMatrix } from "@/components/financeiro/ClientMatrix";
import { ClientPreview } from "@/components/financeiro/ClientPreview";
import { OpenAging } from "@/components/financeiro/OpenAging";
import { SearchInput } from "@/components/financeiro/SearchInput";
import {
  btnGhost,
  btnPrimary,
  btnSecondary,
  ConfigError,
  EmptyState,
  PageHeader,
  SegmentedLinks,
} from "@/components/financeiro/ui";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const roundCurrency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const monthLongFmt = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });
const monthShortFmt = new Intl.DateTimeFormat("pt-BR", { month: "short" });
const monthDate = (key: string) => new Date(`${key}-01T00:00:00`);
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const VALID_FILTERS: StatusFilter[] = ["", ...BUCKETS, "ok"];

const GROUP_TITLE: Record<Bucket | "ok", string> = {
  overdue: "Vencidos",
  week: "Vencem em até 7 dias",
  month: "Vencem em 8 a 30 dias",
  later: "Vencem depois de 30 dias",
  ok: "Nada em aberto",
};

/** Sem acento e sem caixa — buscar "camaragibe" tem que achar "Camaragibe". */
function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

interface Entry {
  client: FinancialClientRow;
  billings: FinancialBillingRow[];
  status: ClientStatus;
}

/** Uma linha da lista, vista pela faixa de prazo em que o cliente está agrupado. */
function boardRow({ client, billings, status }: Entry, group: Bucket | "ok", months: string[], today: string): BoardRow {
  const inGroup = status.openItems.filter((i) => bucketOf(i.daysUntilDue) === group);
  const item = inGroup[0];
  const amount = sumItems(inGroup);
  const rest = status.openTotal - amount;
  const missing = item ? missingToSend(client, item) : [];
  const otherLate = group !== "overdue" && status.openItems.some((i) => i.daysUntilDue < 0);

  const step: BoardRow["step"] = !item
    ? { kind: "done", text: "Tudo em dia" }
    : item.sentAt
      ? { kind: "sent", text: `Enviada em ${dayOf(item.sentAt).split("-").reverse().slice(0, 2).join("/")}` }
      : missing.length > 0
        ? {
            kind: "missing",
            text: `${missing.length > 1 ? "Faltam" : "Falta"} ${missing.join(", ").replace(/, ([^,]*)$/, " e $1")}`,
          }
        : { kind: "ready", text: "Pronta para enviar" };

  return {
    id: client.id,
    name: client.name,
    ...splitClientName(client.name),
    canceled: Boolean(client.canceled_at),
    meta: client.bill_meta,
    openTotal: status.openTotal,
    amount,
    rest: rest > 0.005 ? `+ ${roundCurrency.format(rest)} ${otherLate ? "em aberto" : "a vencer"}` : "",
    due: item ? dueText(item.daysUntilDue) : "Sem pendência",
    dueTone: group === "overdue" ? "overdue" : group === "week" ? "pending" : group === "ok" ? "paid" : "neutral",
    step,
    months: months.map((m) => {
      const cell = billings.filter((b) => b.due_date.slice(0, 7) === m);
      const name = monthLongFmt.format(monthDate(m));
      return cell.length === 0
        ? { state: "none", title: `${name}: sem cobrança` }
        : {
            state: worstState(cell, today),
            title: `${name}: ${cell.map((b) => STATE_LABEL[billingState(b, today)].toLowerCase()).join(", ")}`,
          };
    }),
    preview: <ClientPreview client={client} billings={billings} status={status} />,
  };
}

// A listagem precisa refletir status de pagamento atualizado a cada acesso.
export const dynamic = "force-dynamic";

export default async function FinanceiroPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    q?: string;
    ref?: string;
    segment?: string;
    view?: string;
    inactive?: string;
    meta?: string;
    /** Cliente aberto na prévia. */
    c?: string;
  }>;
}) {
  const { status, q, ref, segment, view: viewParam, inactive, meta, c } = await searchParams;
  // "lista" é o padrão e não vai na URL; "matriz" = clientes x meses.
  const view: "lista" | "matriz" = viewParam === "matriz" ? "matriz" : "lista";
  const activeFilter: StatusFilter = VALID_FILTERS.includes(status as StatusFilter) ? (status as StatusFilter) : "";
  const search = q ?? "";
  // Cancelado some da visão por padrão — "incluir inativos" é opt-in, não o contrário.
  const showInactive = inactive === "1";
  const metaOnly = meta === "1";

  let clients: FinancialClientRow[] = [];
  let billings: FinancialBillingRow[] = [];
  try {
    [clients, billings] = await Promise.all([listFinancialClients(), listAllBillings()]);
  } catch (err) {
    return (
      <ConfigError message={err instanceof Error ? err.message : "Erro desconhecido ao conectar ao Supabase."} />
    );
  }

  const today = todayIso();
  const thisMonth = today.slice(0, 7);

  const billingsByClient = new Map<string, FinancialBillingRow[]>();
  for (const b of billings) {
    const own = billingsByClient.get(b.client_id);
    if (own) own.push(b);
    else billingsByClient.set(b.client_id, [b]);
  }
  const all: Entry[] = clients.map((client) => {
    const own = billingsByClient.get(client.id) ?? [];
    return { client, billings: own, status: clientStatus(client, own, today) };
  });

  // Escopo da tela: cancelado só entra quando "incluir inativos" está ligado —
  // afeta tudo (totais, faixas, lista), porque aqui é "quem eu quero olhar",
  // não um recorte dentro de quem já vejo.
  const activeCount = all.filter((e) => !e.client.canceled_at).length;
  const inactiveCount = all.length - activeCount;
  const scope = showInactive ? all : all.filter((e) => !e.client.canceled_at);
  const metaCount = scope.filter((e) => e.client.bill_meta).length;

  // Referências (meses de cobrança) já geradas, mais recente primeiro.
  const refs = [...new Set(billings.map((b) => b.due_date.slice(0, 7)))].sort((a, b) => b.localeCompare(a));
  const activeRef = ref && refs.includes(ref) ? ref : "";
  const segments = distinctSegments(clients);
  const activeSegment = segment && segments.includes(segment) ? segment : "";

  // As faixas somam a base inteira, não o recorte visível — senão o número do
  // filtro mudaria conforme o próprio filtro.
  const scopeItems = scope.flatMap((e) => e.status.openItems);
  const slices = BUCKETS.map((bucket) => ({
    bucket,
    value: sumItems(scopeItems.filter((i) => bucketOf(i.daysUntilDue) === bucket)),
    clients: scope.filter((e) => matchesFilter(e.status, bucket)).length,
  }));
  const okCount = scope.filter((e) => matchesFilter(e.status, "ok")).length;

  const needle = normalize(search);
  // Dígitos da busca — dá pra achar um cliente só pelo final do CNPJ (é o que
  // o PIX recebido mostra: só os 2 primeiros e 2 últimos dígitos). Vazio
  // quando a busca não tem nenhum dígito, pra não "achar" todo mundo sem CNPJ.
  const needleDigits = search.replace(/\D/g, "");
  const visible = scope.filter(
    (e) =>
      matchesFilter(e.status, activeFilter) &&
      (needle === "" ||
        normalize(e.client.name).includes(needle) ||
        (needleDigits !== "" && cnpjDigits(e.client.cnpj ?? "").includes(needleDigits))) &&
      (activeRef === "" || e.billings.some((b) => b.due_date.slice(0, 7) === activeRef)) &&
      (activeSegment === "" || e.client.segment === activeSegment) &&
      (!metaOnly || e.client.bill_meta)
  );

  const hrefWith = (patch: Record<string, string>) => {
    const params = new URLSearchParams();
    const values: Record<string, string> = {
      status: activeFilter,
      q: search,
      ref: activeRef,
      segment: activeSegment,
      view: view === "matriz" ? view : "",
      inactive: showInactive ? "1" : "",
      meta: metaOnly ? "1" : "",
      ...patch,
    };
    for (const [key, value] of Object.entries(values)) if (value) params.set(key, value);
    const query = params.toString();
    return query ? `/financeiro?${query}` : "/financeiro";
  };
  const hasFilter = Boolean(activeFilter || search || activeRef || activeSegment || metaOnly);
  const clearHref = hrefWith({ status: "", q: "", ref: "", segment: "", meta: "" });

  // Quatro meses para trás, o atual e o próximo.
  const months = [-4, -3, -2, -1, 0, 1].map((n) => shiftMonth(thisMonth, n));

  // Com uma faixa escolhida, todos aparecem nela; sem filtro, cada cliente fica
  // na faixa da pendência mais urgente. Dentro da faixa, o mais atrasado antes.
  const groupOf = (e: Entry): Bucket | "ok" =>
    activeFilter || (e.status.openItems[0] ? bucketOf(e.status.openItems[0].daysUntilDue) : "ok");
  const dueIn = (e: Entry, group: string) =>
    e.status.openItems.find((i) => bucketOf(i.daysUntilDue) === group)?.daysUntilDue ?? 0;
  const groups: BoardGroup[] =
    view === "matriz"
      ? []
      : ([...BUCKETS, "ok"] as const)
          .map((group) => {
            const rows = visible
              .filter((e) => groupOf(e) === group)
              .sort(
                (a, b) => dueIn(a, group) - dueIn(b, group) || a.client.name.localeCompare(b.client.name, "pt-BR")
              )
              .map((e) => boardRow(e, group, months, today));
            return { key: group, title: GROUP_TITLE[group], rows, total: rows.reduce((s, r) => s + r.amount, 0) };
          })
          .filter((g) => g.rows.length > 0);

  const visibleOpen = visible.reduce((s, e) => s + e.status.openTotal, 0);
  const visibleOverdue = sumItems(visible.flatMap((e) => e.status.openItems.filter((i) => i.daysUntilDue < 0)));
  const toggleClass = (on: boolean) => `${btnGhost} shrink-0 ${on ? "bg-brand-light !text-brand-ink" : ""}`;

  return (
    <>
      <PageHeader
        title="A receber"
        subtitle={plural(activeCount, "cliente ativo", "clientes ativos")}
        actions={
          <Link href="/financeiro/novo" className={btnPrimary}>
            <Plus size={15} weight="bold" aria-hidden="true" />
            Novo cliente
          </Link>
        }
      />

      {clients.length === 0 ? (
        <EmptyState
          title="Nenhum cliente cadastrado"
          description="Cadastre o primeiro cliente para começar a acompanhar as cobranças."
          action={
            <Link href="/financeiro/novo" className={btnPrimary}>
              <Plus size={15} weight="bold" aria-hidden="true" />
              Novo cliente
            </Link>
          }
        />
      ) : (
        <>
          <OpenAging
            slices={slices}
            openClients={scope.length - okCount}
            oldestDays={Math.max(0, ...scopeItems.map((i) => -i.daysUntilDue))}
            active={activeFilter}
            hrefFor={(bucket) => hrefWith({ status: bucket })}
          />

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <div className="min-w-0 flex-[1_1_16rem]">
              <SearchInput initialValue={search} />
            </div>
            <div className="min-w-0 flex-[1_1_9rem] sm:max-w-52">
              <FilterSelect
                name="ref"
                label="Mês de referência"
                defaultValue={activeRef}
                options={[
                  { value: "", label: "Todos os meses" },
                  ...refs.map((m) => ({ value: m, label: capitalize(monthLongFmt.format(monthDate(m))) })),
                ]}
                basePath="/financeiro"
              />
            </div>
            {segments.length > 0 && (
              <div className="min-w-0 flex-[1_1_9rem] sm:max-w-52">
                <FilterSelect
                  name="segment"
                  label="Segmento"
                  defaultValue={activeSegment}
                  options={[
                    { value: "", label: "Todos os segmentos" },
                    ...segments.map((s) => ({ value: s, label: s })),
                  ]}
                  basePath="/financeiro"
                />
              </div>
            )}
            <SegmentedLinks
              label="Modo de exibição"
              options={[
                { href: hrefWith({ view: "" }), label: "Lista", active: view === "lista", icon: Rows },
                { href: hrefWith({ view: "matriz" }), label: "Matriz", active: view === "matriz", icon: SquaresFour },
              ]}
            />
          </div>

          <div className="mb-2 mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <p className="px-1 text-xs text-secondary-ink">
              {plural(visible.length, "cliente", "clientes")} ·{" "}
              <strong className="font-medium tabular-nums text-ink">{currency.format(visibleOpen)}</strong> em aberto
              {hasFilter && visibleOverdue > 0 && (
                <>
                  {" · "}
                  <strong className="font-medium tabular-nums text-overdue-ink">
                    {currency.format(visibleOverdue)}
                  </strong>{" "}
                  vencidos
                </>
              )}
              {hasFilter && (
                <Link href={clearHref} className="ml-2 font-medium text-brand-ink hover:text-brand-ink-hover">
                  Limpar filtros
                </Link>
              )}
            </p>
            <div className="flex flex-wrap items-center gap-1">
              {metaCount > 0 && (
                <Link
                  href={hrefWith({ meta: metaOnly ? "" : "1" })}
                  scroll={false}
                  aria-current={metaOnly ? "true" : undefined}
                  className={toggleClass(metaOnly)}
                >
                  <Megaphone size={15} aria-hidden="true" />
                  Só com Meta ({metaCount})
                </Link>
              )}
              {inactiveCount > 0 && (
                <Link
                  href={hrefWith({ inactive: showInactive ? "" : "1" })}
                  scroll={false}
                  aria-current={showInactive ? "true" : undefined}
                  className={toggleClass(showInactive)}
                >
                  <ProhibitInset size={15} aria-hidden="true" />
                  Incluir cancelados ({inactiveCount})
                </Link>
              )}
            </div>
          </div>

          {visible.length === 0 ? (
            <EmptyState
              title="Nenhum cliente encontrado"
              description={search ? `Nada corresponde a "${search}" com esse filtro.` : "Nenhum cliente com esses filtros."}
              action={
                <Link href={clearHref} className={btnSecondary}>
                  Limpar filtros
                </Link>
              }
            />
          ) : view === "matriz" ? (
            <ClientMatrix
              rows={visible.toSorted((a, b) => a.client.name.localeCompare(b.client.name, "pt-BR"))}
              months={refs.slice(0, 6).reverse()}
              today={today}
            />
          ) : (
            <ClientBoard
              groups={groups}
              months={months.map((key) => ({
                key,
                label: monthShortFmt.format(monthDate(key)).replace(".", ""),
                current: key === thisMonth,
              }))}
              initialId={c}
              segmentSuggestions={segments}
            />
          )}
        </>
      )}
    </>
  );
}
