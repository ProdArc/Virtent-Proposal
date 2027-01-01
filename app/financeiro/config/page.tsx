import Link from "next/link";
import { cookies } from "next/headers";
import { Barcode, CaretRight, Plug, SignOut, UserCircle } from "@phosphor-icons/react/dist/ssr";
import { getSessionUser } from "@/lib/auth";
import { getAvatarSignedUrl } from "@/lib/profile";
import { listConnections } from "@/lib/pluggy-connections";
import { logoutAction } from "@/app/logout/actions";
import { btnSecondary, CardHeader, PageHeader, Panel } from "@/components/financeiro/ui";
import { ThemePicker } from "@/components/financeiro/shell/ThemeToggle";
import { AvatarButtons } from "./AvatarButtons";

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const dynamic = "force-dynamic";

export default async function ConfiguracoesPage() {
  const user = await getSessionUser();
  const [avatarUrl, connections, cookieStore] = await Promise.all([
    user ? getAvatarSignedUrl(user) : null,
    listConnections().catch(() => null),
    cookies(),
  ]);
  const saved = cookieStore.get("fin_theme")?.value;
  const bankStatus =
    connections === null
      ? "Traz as movimentações do banco para o Caixa"
      : connections.length === 0
        ? "Nenhuma conta conectada"
        : `${connections.length} ${connections.length === 1 ? "conta conectada" : "contas conectadas"}`;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Configurações" subtitle="Sua conta, a aparência e os bancos conectados" />

      <div className="space-y-4">
        <Panel className="sm:p-6">
          <div className="flex flex-wrap items-center gap-4">
            <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-raised text-muted">
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <UserCircle size={34} aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[17px] font-semibold tracking-[-0.01em] text-ink">
                {user ? capitalize(user) : "Virtent"}
              </p>
              <p className="text-xs text-secondary-ink">Conectado neste aparelho</p>
            </div>
            <AvatarButtons hasAvatar={Boolean(avatarUrl)} />
          </div>
        </Panel>

        <Panel className="sm:p-6">
          <CardHeader title="Aparência" description="Vale só para este aparelho" />
          <ThemePicker initial={saved === "dark" || saved === "light" ? saved : "auto"} />
        </Panel>

        <Panel padded={false} className="p-1.5">
          <Link
            href="/financeiro/caixa/banco/conectar"
            className="flex items-center gap-3 rounded-2xl p-3 transition-colors hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 sm:px-[18px]"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-raised text-muted">
              <Plug size={18} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold tracking-[-0.01em] text-ink">Bancos conectados</span>
              <span className="block text-xs text-secondary-ink">{bankStatus}</span>
            </span>
            <CaretRight size={16} weight="bold" aria-hidden="true" className="shrink-0 text-subtle" />
          </Link>
          <Link
            href="/financeiro/config/boletos"
            className="flex items-center gap-3 rounded-2xl p-3 transition-colors hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 sm:px-[18px]"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-raised text-muted">
              <Barcode size={18} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold tracking-[-0.01em] text-ink">Boletos</span>
              <span className="block text-xs text-secondary-ink">Quem já tem os dados para receber boleto</span>
            </span>
            <CaretRight size={16} weight="bold" aria-hidden="true" className="shrink-0 text-subtle" />
          </Link>
        </Panel>

        <form action={logoutAction} className="px-1">
          <button type="submit" className={btnSecondary}>
            <SignOut size={15} aria-hidden="true" />
            Sair da conta
          </button>
        </form>
      </div>
    </div>
  );
}
