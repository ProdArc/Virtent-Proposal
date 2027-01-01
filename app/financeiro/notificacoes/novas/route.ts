import { cookies } from "next/headers";
import { requireSession } from "@/lib/auth";
import { isUnread, loadNotifications, parseSeen, SEEN_COOKIE } from "@/lib/notifications";

export const dynamic = "force-dynamic";

/** Quantas novidades desde a última visita à tela: alimenta o contador do menu. */
export async function GET() {
  if (await requireSession()) return Response.json({ count: 0 }, { status: 401 });
  try {
    const seenAt = parseSeen((await cookies()).get(SEEN_COOKIE)?.value);
    const count = (await loadNotifications()).filter((item) => isUnread(item, seenAt)).length;
    return Response.json({ count });
  } catch (error) {
    console.error("[notificacoes]", error instanceof Error ? error.message : "erro desconhecido");
    return Response.json({ count: 0 }, { status: 500 });
  }
}

/** Marca tudo como visto neste navegador. */
export async function POST() {
  if (await requireSession()) return new Response(null, { status: 401 });
  (await cookies()).set(SEEN_COOKIE, new Date().toISOString(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/financeiro",
    maxAge: 60 * 60 * 24 * 365,
  });
  return new Response(null, { status: 204 });
}
