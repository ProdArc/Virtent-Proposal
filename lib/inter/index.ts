import "server-only";
import { getSupabaseServerClient } from "../supabase";
import { createInterClient, type InterClient } from "./client";
import { loadInterConfig } from "./config";
import { createSupabaseTokenStore } from "./token-store";

let client: InterClient | null = null;

export function getInterClient(): InterClient {
  if (!client) {
    const config = loadInterConfig();
    client = createInterClient(config, createSupabaseTokenStore(getSupabaseServerClient, config.clientSecret));
  }
  return client;
}
