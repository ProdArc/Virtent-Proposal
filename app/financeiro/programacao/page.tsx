import { Info } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { btnSecondary, ConfigError, EmptyState, PageHeader, SectionTitle } from "@/components/financeiro/ui";
import { chargesEnabled, dailyScheduleActive } from "@/lib/charges/daily";
import { getChargeProvider } from "@/lib/charges";
import { loadActivity, type Activity } from "@/lib/charges/activity";
import { eventsOf, hasFailed, loadSchedule, readyNow, type Schedule, type ScheduleItem } from "@/lib/charges/schedule";
import { localToday, shiftMonth } from "@/lib/dates";
import { getInvoiceProvider } from "@/lib/invoices";
import { Calendar } from "./Calendar";
import { LivePanel } from "./LivePanel";
import { Pipeline, STATE } from "./Pipeline";

export const dynamic = "force-dynamic";

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const monthFmt = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const dayFmt = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const LEGEND = ["done", "scheduled", "waiting", "running", "blocked", "failed", "manual"] as const;

/** Não depende de o cliente estar ligado: a linha não pode fugir do lugar quando alguém mexe na chave. */
const byFailure = (a: ScheduleItem, b: ScheduleItem) =>
  Number(hasFailed(b)) - Number(hasFailed(a)) || a.dueDate.localeCompare(b.dueDate) || a.clientName.localeCompare(b.clientName, "pt-BR");

/** Por que as datas do mapa podem não acontecer sozinhas. */
function notices(enabledClients: number, invoices: "live" | "test" | "off" | "error"): string[] {
  const list: string[] = [];
  if (!chargesEnabled()) list.push("A emissão automática está desligada: nada sai até ela ser ligada.");
  else if (!dailyScheduleActive()) {
    list.push("Ainda não há horário diário. Ligar um cliente não emite na hora: o que está pronto sai quando você clica em Emitir e enviar agora.");
  }
  if (enabledClients === 0) {
    list.push("Nenhum cliente está com o boleto automático ligado. As datas são uma previsão de quando cada um sairia.");
  }
  if (invoices === "test") list.push("A nota fiscal está no ambiente de testes: ela não sai sozinha, e a NFe precisa ser anexada à mão.");
  if (invoices === "off") list.push("A nota fiscal automática está desligada: a NFe precisa ser anexada à mão.");
  if (invoices === "error") list.push("A nota fiscal está mal configurada e não sai sozinha: confira as variáveis do emissor na Vercel.");
  return list;
}

function invoiceMode(): "live" | "test" | "off" | "error" {
  try {
    const provider = getInvoiceProvider();
    return provider ? (provider.live ? "live" : "test") : "off";
  } catch {
    return "error";
  }
}

export default async function ProgramacaoPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const today = localToday();
  const month = typeof params.mes === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(params.mes) ? params.mes : today.slice(0, 7);
  const day = typeof params.dia === "string" && params.dia.startsWith(`${month}-`) ? params.dia : null;

  const invoices = invoiceMode();
  let schedule: Schedule;
  let activity: Activity;
  try {
    [schedule, activity] = await Promise.all([loadSchedule(month, invoices === "live", today), loadActivity()]);
  } catch (err) {
    return <ConfigError message={err instanceof Error ? err.message : "Erro desconhecido."} />;
  }

  const enabledClients = new Set(schedule.items.filter((i) => i.enabled).map((i) => i.clientId)).size;
  const everyone = params.ver !== "ligados";
  const active = chargesEnabled();
  let live: boolean | null = null;
  try {
    if (active) live = getChargeProvider().live;
  } catch {
    // Banco mal configurado: a tela de Boletos mostra o motivo.
  }
  const now = readyNow(schedule.items, today);
  const ready = {
    lines: [
      now.boleto && plural(now.boleto, "boleto com Pix", "boletos com Pix"),
      now.invoice && plural(now.invoice, "nota fiscal", "notas fiscais"),
      now.email && plural(now.email, "e-mail", "e-mails"),
      now.reminder && plural(now.reminder, "lembrete", "lembretes"),
    ].filter((line) => line !== 0),
    clients: now.clients,
    stuck: now.stuck,
  };
  const failed = schedule.items.filter(hasFailed).sort(byFailure);
  const visible = schedule.items.filter((i) => everyone || i.enabled);

  const hrefOf = ({ mes = month, dia = day, ver = everyone }: { mes?: string; dia?: string | null; ver?: boolean }) => {
    const query = new URLSearchParams({ mes });
    if (dia) query.set("dia", dia);
    if (!ver) query.set("ver", "ligados");
    return `/financeiro/programacao?${query}`;
  };

  const title = monthFmt.format(new Date(`${month}-01T00:00:00Z`));
  const list = (
    day
      ? visible.filter((item) => eventsOf(item).some((e) => e.day === day))
      : visible.filter((item) => item.dueDate.startsWith(month) && !hasFailed(item))
  ).sort(byFailure);
  const warnings = notices(enabledClients, invoices);

  return (
    <>
      <PageHeader
        title="Programação"
        subtitle="Quando sai cada boleto, nota fiscal e e-mail, e o que deu errado no caminho"
        actions={
          <Link href="/financeiro/config/boletos" className={btnSecondary}>
            Abrir Boletos
          </Link>
        }
      />

      <LivePanel
        initial={activity}
        today={today}
        ready={ready}
        enabledCount={enabledClients}
        canRun={live !== null}
        live={live === true}
        schedule={active && dailyScheduleActive() ? "Roda sozinho todo dia, entre 9h e 10h." : ""}
        incomplete={schedule.incomplete}
      />

      {warnings.length > 0 && (
        <ul className="mb-6 space-y-1.5 rounded-2xl bg-pending-bg px-4 py-3 text-[13px] text-pending-ink">
          {warnings.map((text) => (
            <li key={text} className="flex gap-2">
              <Info size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
              {text}
            </li>
          ))}
        </ul>
      )}

      <section className="mb-6" id="deu-errado">
        <SectionTitle>Deu errado ({failed.length})</SectionTitle>
        {failed.length > 0 ? (
          <Pipeline items={failed} active={active} />
        ) : (
          <p className="px-1 text-[13px] text-secondary-ink">Nenhuma etapa com erro.</p>
        )}
        {schedule.orphans > 0 && (
          <p className="mt-2 px-1 text-[13px] text-secondary-ink">
            {plural(schedule.orphans, "boleto de cobrança excluída também precisa", "boletos de cobranças excluídas também precisam")} de atenção.{" "}
            <Link href="/financeiro/config/boletos" className="rounded text-ink underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50">
              Ver em Boletos
            </Link>
          </p>
        )}
      </section>

      <nav aria-label="Clientes no mapa" className="mb-3 inline-flex rounded-[10px] bg-raised p-[3px] shadow-bevel-in">
        {[true, false].map((all) => (
          <Link
            key={String(all)}
            href={hrefOf({ ver: all })}
            scroll={false}
            aria-current={everyone === all ? "true" : undefined}
            className={`flex h-7 items-center rounded-[7px] px-3 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 pointer-coarse:h-10 ${
              everyone === all ? "bg-selected text-ink shadow-bevel-selected" : "text-secondary-ink"
            }`}
          >
            {all ? "Todos os clientes" : `Só os ligados (${enabledClients})`}
          </Link>
        ))}
      </nav>

      <Calendar
        month={month}
        title={capitalize(title)}
        today={today}
        selected={day}
        events={visible.flatMap(eventsOf)}
        hrefOf={hrefOf}
        previous={schedule.hasBefore ? shiftMonth(month, -1) : null}
        next={schedule.hasAfter ? shiftMonth(month, 1) : null}
      />

      <section className="mt-6">
        <SectionTitle
          action={
            day && (
              <Link href={hrefOf({ dia: null })} scroll={false} className={btnSecondary}>
                Ver o mês todo
              </Link>
            )
          }
        >
          {day ? capitalize(dayFmt.format(new Date(`${day}T00:00:00Z`))) : `Vencem em ${title}`} ({list.length})
        </SectionTitle>
        <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1.5 px-1">
          {LEGEND.map((key) => {
            const { label, icon: IconCmp, mark } = STATE[key];
            return (
              <li key={key} className="flex items-center gap-1.5 text-xs text-secondary-ink">
                <span aria-hidden="true" className={`flex h-5 w-5 items-center justify-center rounded-full ${mark}`}>
                  <IconCmp size={11} weight="bold" />
                </span>
                {label}
              </li>
            );
          })}
        </ul>
        {list.length > 0 ? (
          <Pipeline items={list} active={active} />
        ) : (
          <EmptyState
            title="Nenhuma cobrança aqui"
            description={failed.length > 0 && !day ? "O que deu errado está no começo da tela." : "Escolha outro dia ou outro mês no calendário."}
          />
        )}
      </section>
    </>
  );
}
