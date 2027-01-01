import "server-only";
import { createInterCharges } from "../inter/charges";
import { createInterClient } from "../inter/client";
import { loadInterConfig } from "../inter/config";
import { createSupabaseTokenStore } from "../inter/token-store";
import { getSupabaseServerClient } from "../supabase";
import type { ChargeProvider } from "./types";

let provider: ChargeProvider | null = null;

/** Único ponto em que o sistema escolhe o banco das cobranças. */
export function getChargeProvider(): ChargeProvider {
  if (!provider) {
    const config = loadInterConfig();
    const store = createSupabaseTokenStore(getSupabaseServerClient, config.clientSecret);
    provider = createInterCharges(createInterClient(config, store));
  }
  return provider;
}
