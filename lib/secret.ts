import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

const digest = (text: string) => createHash("sha256").update(text).digest();

/** Compara sem vazar, pelo tempo de resposta, quanto do segredo acertou. Sem segredo configurado, nunca confere. */
export function secretMatches(received: string | null, expected: string | undefined): boolean {
  return Boolean(expected) && timingSafeEqual(digest(received ?? ""), digest(expected ?? ""));
}
