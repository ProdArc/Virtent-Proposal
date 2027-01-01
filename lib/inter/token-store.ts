import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface StoredToken {
  token: string;
  expiresAt: number;
}

export interface TokenStore {
  read(key: string): Promise<StoredToken | null>;
  write(key: string, value: StoredToken): Promise<void>;
}

// A chave sai do próprio Client Secret: não exige mais uma variável e, se a
// credencial for trocada, o token antigo deixa de abrir e é pedido outro.
function deriveKey(secret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, "", "virtent-inter-token", 32));
}

export function encryptToken(token: string, secret: string, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(secret), iv).setAAD(Buffer.from(context));
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

export function decryptToken(encrypted: string, secret: string, context: string): string | null {
  try {
    const raw = Buffer.from(encrypted, "base64");
    const decipher = createDecipheriv("aes-256-gcm", deriveKey(secret), raw.subarray(0, 12), { authTagLength: 16 })
      .setAAD(Buffer.from(context))
      .setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/**
 * Token no banco porque cada instância da Vercel tem a própria memória, e o
 * Inter limita a 5 pedidos de token por minuto. Falha aqui não impede a
 * cobrança: o módulo só volta a pedir um token novo.
 */
export function createSupabaseTokenStore(getClient: () => SupabaseClient, secret: string): TokenStore {
  return {
    async read(key) {
      const { data, error } = await getClient()
        .from("inter_tokens")
        .select("token_encrypted, expires_at")
        .eq("cache_key", key)
        .maybeSingle();
      if (error) {
        console.warn("[inter] não foi possível ler o token salvo:", error.code);
        return null;
      }
      const token = data && decryptToken(data.token_encrypted, secret, key);
      return token ? { token, expiresAt: Date.parse(data.expires_at) } : null;
    },
    async write(key, { token, expiresAt }) {
      const { error } = await getClient()
        .from("inter_tokens")
        .upsert({
          cache_key: key,
          token_encrypted: encryptToken(token, secret, key),
          expires_at: new Date(expiresAt).toISOString(),
          updated_at: new Date().toISOString(),
        });
      if (error) console.warn("[inter] não foi possível salvar o token:", error.code);
    },
  };
}
