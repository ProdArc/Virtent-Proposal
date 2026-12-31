import type { Viewport } from "next";
import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";
import { Gear, SignOut, SquaresFour } from "@phosphor-icons/react/dist/ssr";
import { getSessionUser } from "@/lib/auth";
import { getAvatarSignedUrl } from "@/lib/profile";
import { logoutAction } from "@/app/logout/actions";
import {
  FinanceBottomNav,
  FinanceSidebarNav,
} from "@/components/financeiro/shell/FinanceNav";
import { Toaster } from "@/components/financeiro/Toast";
import { ThemeToggle } from "@/components/financeiro/shell/ThemeToggle";

// viewport-fit=cover deixa o conteúdo ocupar a tela inteira no iPhone com
// notch; a barra de abas respeita a área segura via env(safe-area-inset-*).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Cor da barra do navegador acompanha o tema do aparelho.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#EDEBE9" },
    { media: "(prefers-color-scheme: dark)", color: "#08090A" },
  ],
};

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Casca única do financeiro: menu lateral no desktop, barra de abas
 * flutuante no celular. As páginas só renderizam o conteúdo — nada de
 * cabeçalho com "Sair", abas ou container próprio.
 */
export default async function FinanceiroLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  // Tema escolhido no botão de sol/lua (cookie fin_theme). Sem escolha, "auto" =
  // segue o aparelho.
  const saved = (await cookies()).get("fin_theme")?.value;
  const theme = saved === "dark" || saved === "light" ? saved : "auto";
  const name = user ? capitalize(user) : "";
  const initial = name.charAt(0) || "V";
  const avatarUrl = user ? await getAvatarSignedUrl(user) : null;

  return (
    <div data-theme={theme} className="fin-app min-h-dvh bg-canvas text-ink lg:pl-64">
      {/* Desktop */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-canvas px-3 py-5 lg:flex">
        <div className="flex items-center justify-between gap-2">
          <Link href="/painel" className="flex items-center gap-3 px-2">
            <Image
              src="/images/virtent-logo-icon.png"
              alt="Virtent"
              width={36}
              height={36}
              className="rounded-xl"
            />
            <span>
              <span className="block text-sm font-bold leading-tight text-ink">Virtent</span>
              <span className="block text-xs text-secondary-ink">Financeiro</span>
            </span>
          </Link>
          <ThemeToggle />
        </div>

        <div className="mt-8">
          <FinanceSidebarNav />
        </div>

        <div className="mt-auto flex flex-col gap-1 border-t border-hairline pt-4">
          <Link
            href="/financeiro/config"
            className="flex h-9 items-center gap-3 rounded-lg px-2.5 text-[13.5px] text-muted transition-colors hover:bg-track/60 hover:text-ink"
          >
            <Gear size={18} aria-hidden="true" />
            Configurações
          </Link>
          <Link
            href="/painel"
            className="flex h-9 items-center gap-3 rounded-lg px-2.5 text-[13.5px] text-muted transition-colors hover:bg-track/60 hover:text-ink"
          >
            <SquaresFour size={18} aria-hidden="true" />
            Painel da Virtent
          </Link>
          <form action={logoutAction}>
            <button
              type="submit"
              className="flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-[13.5px] text-muted transition-colors hover:bg-track/60 hover:text-ink"
            >
              <SignOut size={18} aria-hidden="true" />
              Sair{name && <span className="text-secondary-ink">· {name}</span>}
            </button>
          </form>
        </div>
      </aside>

      {/* Celular */}
      <header className="flex items-center justify-between px-4 pb-1 pt-[max(0.875rem,env(safe-area-inset-top))] sm:px-6 lg:hidden">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand text-sm font-bold text-white">
            {avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              initial
            )}
          </span>
          <span>
            <span className="block text-[12px] leading-tight text-secondary-ink">Olá</span>
            <span className="block text-sm font-bold leading-tight text-ink">
              {name || "Virtent"}
            </span>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link
            href="/financeiro/config"
            aria-label="Configurações"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-card text-muted shadow-card transition-colors active:bg-neutral-bg"
          >
            <Gear size={20} aria-hidden="true" />
          </Link>
          <form action={logoutAction}>
            <button
              type="submit"
              aria-label="Sair"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-card text-muted shadow-card transition-colors active:bg-neutral-bg"
            >
              <SignOut size={20} aria-hidden="true" />
            </button>
          </form>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1240px] px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-3 sm:px-6 lg:px-8 lg:pb-14 lg:pt-8">
        {children}
      </main>

      <FinanceBottomNav />
      <Toaster />
    </div>
  );
}
