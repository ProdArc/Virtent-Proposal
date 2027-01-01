import "server-only";
import { cookies } from "next/headers";

/** Tema escolhido no botão de sol/lua (cookie fin_theme). Sem escolha, segue o aparelho. */
export async function readTheme(): Promise<"light" | "dark" | "auto"> {
  const saved = (await cookies()).get("fin_theme")?.value;
  return saved === "dark" || saved === "light" ? saved : "auto";
}
