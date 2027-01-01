import "server-only";

// Listas públicas de municípios. Só a UF sai daqui.
const SOURCES = [
  (uf: string) => `https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios`,
  (uf: string) => `https://brasilapi.com.br/api/ibge/municipios/v1/${uf}?providers=gov`,
];

interface City {
  nome: string;
  id?: number | string;
  codigo_ibge?: string;
}

const cache = new Map<string, Map<string, string>>();

/** A Receita grava sem acento, hífen nem apóstrofo: "SANTA BARBARA D OESTE". */
const normalize = (name: string) =>
  name.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");

async function loadCities(uf: string, request: typeof fetch): Promise<Map<string, string>> {
  const known = cache.get(uf);
  if (known) return known;
  for (const source of SOURCES) {
    try {
      const response = await request(source(uf), {
        headers: { "User-Agent": "erp/1.0" },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) continue;
      const cities = new Map(
        ((await response.json()) as City[]).map((c) => [normalize(c.nome), String(c.codigo_ibge ?? c.id)])
      );
      if (cities.size === 0) continue;
      cache.set(uf, cities);
      return cities;
    } catch {
      // Tenta a próxima fonte.
    }
  }
  throw new Error("a lista de municípios do IBGE não respondeu");
}

/** Código do IBGE, ou null se a UF não tiver um município com esse nome. */
export async function findCityCode(city: string, uf: string, request: typeof fetch = fetch): Promise<string | null> {
  return (await loadCities(uf.trim().toUpperCase(), request)).get(normalize(city)) ?? null;
}
