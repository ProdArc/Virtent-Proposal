import { Barcode, CheckCircle, EnvelopeSimple, FileText, Receipt, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import type { Icon } from "@phosphor-icons/react";
import { cookies } from "next/headers";
import Link from "next/link";
import { MarkSeen } from "@/components/financeiro/shell/NotificationsLink";
import { btnSecondary, ConfigError, EmptyState, PageHeader, Panel, SectionTitle } from "@/components/financeiro/ui";
import { localToday, shiftDay } from "@/lib/dates";
import { isUnread, loadNotifications, parseSeen, SEEN_COOKIE, type Notification, type NotificationKind } from "@/lib/notifications";

export const dynamic = "force-dynamic";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

const GROUPS: { kind: NotificationKind; title: string; icon: Icon; tone: string }[] = [
  { kind: "boleto", title: "Boletos para conferir", icon: Barcode, tone: "bg-pending-bg text-pending-ink" },
  { kind: "invoice", title: "Notas fiscais para conferir", icon: FileText, tone: "bg-pending-bg text-pending-ink" },
  { kind: "overdue", title: "Clientes em atraso", icon: WarningCircle, tone: "bg-overdue-bg text-overdue-ink" },
  { kind: "to_send", title: "Cobranças para enviar", icon: EnvelopeSimple, tone: "bg-pending-bg text-pending-ink" },
  { kind: "payable", title: "Contas a pagar", icon: Receipt, tone: "bg-neutral-bg text-neutral-ink" },
];

function Rows({ items, icon: IconCmp, tone, seenAt }: { items: Notification[]; icon: Icon; tone: string; seenAt: string }) {
  return (
    <Panel padded={false} className="p-1.5">
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <Link
              href={item.href}
              className="flex items-center gap-3 rounded-2xl p-3 transition-colors hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 sm:px-[18px]"
            >
              <span aria-hidden="true" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tone}`}>
                <IconCmp size={17} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-medium text-ink">
                  <span className="min-w-0 truncate">{item.title}</span>
                  {isUnread(item, seenAt) && (
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand">
                      <span className="sr-only">Nova</span>
                    </span>
                  )}
                </span>
                <span className={`block text-xs ${item.urgent ? "text-overdue-ink" : "text-secondary-ink"}`}>{item.text}</span>
              </span>
              <span className="shrink-0 text-sm font-medium tabular-nums text-ink">
                {item.kind === "received" && "+"}
                {currency.format(item.amount)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const dayTitle = (day: string, today: string) =>
  day === today ? "hoje" : day === shiftDay(today, -1) ? "ontem" : day.split("-").reverse().join("/");

export default async function NotificacoesPage() {
  const today = localToday();
  let items: Notification[];
  try {
    items = await loadNotifications(today);
  } catch (err) {
    return <ConfigError message={err instanceof Error ? err.message : "Erro desconhecido."} />;
  }

  const seenAt = parseSeen((await cookies()).get(SEEN_COOKIE)?.value, today);
  const unread = items.filter((item) => isUnread(item, seenAt)).length;
  const received = items.filter((item) => item.kind === "received");
  const days = [...new Set(received.map((item) => item.day))];

  return (
    <div className="mx-auto max-w-3xl">
      <MarkSeen />
      <PageHeader
        title="Notificações"
        subtitle={unread === 0 ? "Nenhuma novidade desde a sua última visita" : `${unread} ${unread === 1 ? "nova" : "novas"} desde a sua última visita`}
        actions={
          <Link href="/financeiro/programacao" className={btnSecondary}>
            Ver programação
          </Link>
        }
      />
      {items.length === 0 ? (
        <EmptyState
          title="Tudo em dia"
          description="Atrasos, cobranças para enviar, contas perto de vencer e pagamentos recebidos aparecem aqui."
        />
      ) : (
        <div className="space-y-6">
          {GROUPS.map(({ kind, title, icon, tone }) => {
            const group = items.filter((item) => item.kind === kind);
            return (
              group.length > 0 && (
                <section key={kind}>
                  <SectionTitle>
                    {title} ({group.length})
                  </SectionTitle>
                  <Rows items={group} icon={icon} tone={tone} seenAt={seenAt} />
                </section>
              )
            );
          })}
          {days.map((day) => (
            <section key={day}>
              <SectionTitle>Recebido {dayTitle(day, today)}</SectionTitle>
              <Rows items={received.filter((item) => item.day === day)} icon={CheckCircle} tone="bg-paid-bg text-paid-ink" seenAt={seenAt} />
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
