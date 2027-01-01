import Image from "next/image";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { defaultHome } from "@/lib/device";
import { readTheme } from "@/lib/theme";
import { LoginForm } from "./LoginForm";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : await defaultHome();

  const user = await getSessionUser();
  if (user) {
    redirect(safeNext);
  }

  return (
    <div
      data-theme={await readTheme()}
      className="fin-app flex min-h-dvh flex-col items-center justify-center bg-canvas px-4 py-12 text-ink"
    >
      <main className="w-full max-w-[360px]">
        <Image
          src="/images/virtent-logo-icon.png"
          alt="Virtent"
          width={48}
          height={48}
          priority
          className="mx-auto rounded-2xl"
        />
        <h1 className="mt-5 text-center text-[26px] font-semibold leading-[1.15] tracking-[-0.025em]">
          Entrar na Virtent
        </h1>
        <p className="mt-1.5 text-center text-sm text-secondary-ink">Propostas e financeiro da equipe.</p>
        <LoginForm next={safeNext} />
      </main>
    </div>
  );
}
