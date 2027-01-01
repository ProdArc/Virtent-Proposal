import "server-only";
import { X509Certificate } from "node:crypto";
import { dayOf } from "../dates";
import { createInterCharges } from "../inter/charges";
import { createInterClient } from "../inter/client";
import { loadInterConfig } from "../inter/config";
import { createSupabaseTokenStore } from "../inter/token-store";
import { getSupabaseServerClient } from "../supabase";
import type { ChargeProvider } from "./types";

let provider: ChargeProvider | null = null;

function expiryOf(certificate: string | Buffer): string | null {
  try {
    return dayOf(new X509Certificate(certificate).validTo);
  } catch {
    return null;
  }
}

/** Único ponto em que o sistema escolhe o banco das cobranças. */
export function getChargeProvider(): ChargeProvider {
  if (!provider) {
    const config = loadInterConfig();
    const store = createSupabaseTokenStore(getSupabaseServerClient, config.clientSecret);
    provider = createInterCharges(createInterClient(config, store), {
      live: config.env === "production",
      credentialsExpireOn: expiryOf(config.cert),
    });
  }
  return provider;
}
