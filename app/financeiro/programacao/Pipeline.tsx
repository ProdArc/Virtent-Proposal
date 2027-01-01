import { Barcode, Check, Clock, EnvelopeSimple, FileText, HandCoins, Hourglass, Minus, User, Warning, X } from "@phosphor-icons/react/dist/ssr";
import type { Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { Panel } from "@/components/financeiro/ui";
import { BILLING_KIND_LABEL } from "@/lib/billing-methods";
import { AutoSwitch } from "./AutoSwitch";
import type { Reminder, ScheduleItem, Step, StepKey, StepState } from "@/lib/charges/schedule";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const shortDay = (day: string) => `${day.slice(8)}/${day.slice(5, 7)}`;
const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1).replace(/\.$/, "")}.`;

const STEP: Record<StepKey, { label: string; icon: Icon }> = {
  boleto: { label: "Boleto e Pix", icon: Barcode },
  invoice: { label: "Nota fiscal", icon: FileText },
  email: { label: "E-mail", icon: EnvelopeSimple },
  payment: { label: "Pagamento", icon: HandCoins },
};

export const STATE: Record<StepState, { label: string; icon: Icon; mark: string; text: string }> = {
  done: { label: "Feito", icon: Check, mark: "bg-paid-bg text-paid-ink", text: "text-secondary-ink" },
  running: { label: "Em andamento", icon: Hourglass, mark: "bg-onboarding-bg text-onboarding-ink", text: "text-onboarding-ink" },
  scheduled: { label: "Programado", icon: Clock, mark: "bg-raised text-ink", text: "text-secondary-ink" },
  waiting: { label: "Espera outra etapa", icon: Clock, mark: "border border-dashed border-line text-secondary-ink", text: "text-secondary-ink" },
  blocked: { label: "Vai travar", icon: Warning, mark: "bg-pending-bg text-pending-ink", text: "text-pending-ink" },
  failed: { label: "Deu errado", icon: X, mark: "bg-overdue-solid text-white", text: "font-medium text-overdue-ink" },
  late: { label: "Cliente em atraso", icon: Warning, mark: "bg-overdue-bg text-overdue-ink", text: "text-overdue-ink" },
  manual: { label: "À mão", icon: User, mark: "bg-neutral-bg text-neutral-ink", text: "text-secondary-ink" },
  none: { label: "Não se aplica", icon: Minus, mark: "bg-neutral-bg text-neutral-ink", text: "text-secondary-ink" },
};

const REMINDER_LABEL: Record<Reminder["kind"], string> = {
  boleto: "envio",
  before_due: "antes de vencer",
  overdue_3: "3 dias de atraso",
  overdue_7: "7 dias de atraso",
};

function StepCell({ step, last }: { step: Step; last: boolean }) {
  const { label, icon: StepIcon } = STEP[step.key];
  const state = STATE[step.state];
  return (
    <li className="relative flex gap-3 pb-3 last:pb-0 md:block md:pb-0 md:pr-3">
      {/* A linha liga uma etapa à outra: em pé no celular, deitada no computador. */}
      {!last && (
        <span
          aria-hidden="true"
          className="absolute bottom-0 left-[13px] top-7 w-px bg-line md:bottom-auto md:left-8 md:right-1 md:top-[13px] md:h-px md:w-auto"
        />
      )}
      <span aria-hidden="true" className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${state.mark}`}>
        <state.icon size={14} weight="bold" className={step.state === "running" ? "motion-safe:animate-pulse" : ""} />
      </span>
      <span className="min-w-0 md:mt-1.5 md:block">
        <span className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
          <StepIcon size={14} aria-hidden="true" className="shrink-0 text-muted" />
          {label}
          <span className="sr-only">: {state.label}.</span>
        </span>
        <span className={`block text-xs tabular-nums ${state.text}`}>{step.text}</span>
      </span>
    </li>
  );
}

function PipelineRow({ item, active }: { item: ScheduleItem; active: boolean }) {
  const reasons = item.steps.filter((s) => s.reason);
  const failedReminders = item.reminders.filter((r) => r.state === "failed");
  const ahead = item.reminders.filter((r) => r.state !== "failed");
  return (
    <li className="p-3 sm:px-[18px] sm:py-4" data-item={item.id}>
      <div className="flex flex-col gap-3 lg:flex-row lg:gap-6">
        <div className="min-w-0 lg:w-60 lg:shrink-0">
          <Link
            href={`/financeiro/${item.clientId}?ref=${item.dueDate.slice(0, 7)}`}
            className="rounded text-sm font-medium text-ink hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
          >
            {item.clientName}
          </Link>
          <p className="text-xs tabular-nums text-secondary-ink">
            {BILLING_KIND_LABEL[item.kind]} · vence em {shortDay(item.dueDate)}
          </p>
          <p className="mt-0.5 text-[13px] tabular-nums text-ink">{currency.format(item.amountCents / 100)}</p>
          {(active || item.enabled) && (
            <AutoSwitch
              clientId={item.clientId}
              clientName={item.clientName}
              enabled={item.enabled}
              canEnable={item.canEnable}
            />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <ol className="md:grid md:grid-cols-4">
            {item.steps.map((step, i) => (
              <StepCell key={step.key} step={step} last={i === item.steps.length - 1} />
            ))}
          </ol>
          {(reasons.length > 0 || failedReminders.length > 0) && (
            <ul className="mt-3 space-y-1.5">
              {reasons.map((step) => (
                <li
                  key={step.key}
                  className={`rounded-lg px-3 py-2 text-xs [overflow-wrap:anywhere] ${
                    step.state === "failed" ? "bg-overdue-bg text-overdue-ink" : "bg-pending-bg text-pending-ink"
                  }`}
                >
                  <b className="font-medium">{STEP[step.key].label}:</b> {sentence(step.reason!)}
                </li>
              ))}
              {failedReminders.map((reminder) => (
                <li key={reminder.kind} className="rounded-lg bg-overdue-bg px-3 py-2 text-xs text-overdue-ink [overflow-wrap:anywhere]">
                  <b className="font-medium">Lembrete ({REMINDER_LABEL[reminder.kind]}):</b> {sentence(reminder.reason ?? "não foi enviado")}
                </li>
              ))}
            </ul>
          )}
          {ahead.length > 0 && (
            <p className="mt-2 text-xs tabular-nums text-secondary-ink">
              Lembretes, se não pagar:{" "}
              {ahead.map((r) => `${shortDay(r.day)} (${REMINDER_LABEL[r.kind]}${r.state === "done" ? ", enviado" : ""})`).join(", ")}
            </p>
          )}
        </div>
      </div>
    </li>
  );
}

/** A esteira de cada cobrança, uma por linha. `active`: a emissão automática existe, então dá para ligar clientes. */
export function Pipeline({ items, active }: { items: ScheduleItem[]; active: boolean }) {
  return (
    <Panel padded={false} className="p-1.5">
      <ul className="divide-y divide-hairline">
        {items.map((item) => (
          <PipelineRow key={item.id} item={item} active={active} />
        ))}
      </ul>
    </Panel>
  );
}
