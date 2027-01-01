import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { SignOut } from "@phosphor-icons/react/dist/ssr";
import { logoutAction } from "@/app/logout/actions";
import { Toaster } from "@/components/financeiro/Toast";
import { btnGhost } from "@/components/financeiro/ui";
import { readTheme } from "@/lib/theme";
import { ThemeToggle } from "./ThemeToggle";

/** Casca das telas internas fora do financeiro: painel e propostas. */
export async function InternalShell({ children }: { children: ReactNode }) {
  return (
    <div data-theme={await readTheme()} className="fin-app min-h-dvh bg-canvas text-ink">
      <header className="mx-auto flex w-full max-w-[1040px] items-center justify-between gap-3 px-4 pt-5 sm:px-6">
        <Link href="/painel" className="flex items-center gap-3">
          <Image
            src="/images/virtent-logo-icon.png"
            alt=""
            width={36}
            height={36}
            className="rounded-xl"
          />
          <span className="text-sm font-semibold text-ink">Virtent</span>
        </Link>
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <form action={logoutAction}>
            <button type="submit" className={btnGhost}>
              <SignOut size={16} aria-hidden="true" />
              Sair
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1040px] px-4 pb-14 pt-8 sm:px-6">{children}</main>
      <Toaster />
    </div>
  );
}
